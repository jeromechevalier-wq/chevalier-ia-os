-- 198 : « CE SONT DEUX FACTURES DIFFÉRENTES » : annuler un « Oui, c'est la même facture » donné par erreur (spec facture-sans-pdf, brief R9d).
-- PAS ENCORE INSTALLÉE. Après 113, 121, 128, 140, 189, 191 et 193 (sauvegarde avant, répétition à blanc, une transaction, comptages avant / après).
-- MODIFIE DES DONNÉES EXISTANTES : NON. Une table neuve et vide, deux fonctions, une vue, trois règles de lecture, un index refait, un droit ; aucune ligne écrite à l'installation.
-- APRÈS UN REJEU DE 004, DE 012 OU DE 140 (elles remettent les anciens cadenas des lignes : le bouton refuserait « facture_decidee_figee » ou « reflet_robot_seulement ») OU DE 007 (qui redonne ou reprend des droits) : REJOUER 198.
-- Un rejeu de 128 ne retire ni les règles de lecture ni l'index refait (son index est créé « s'il n'existe pas », poser_socle ne retire que la règle « espace_courant »).
-- Retour arrière : scripts/198-revenir.sql, AVANT 191-revenir.sql. Absent chez les clients de la plateforme (pas de base de données). Prouvée par le test 198 et par tester-lecture.mjs.
--
-- Ce que fait ce fichier (rien n'est supprimé, rien n'est effacé) :
--   1. factures_meme_defaits (SOURCE, ajout seul) : « ce « Oui » est annulé » (la confirmation, M la saisie, A la facture reçue, le scan du « Oui », le dernier rang de scan de M au clic).
--   2. Règles de lecture RESTRICTIVES : les scans de M d'avant le clic (et toute lecture du scan du « Oui ») et la confirmation annulée ne sont plus lus par personne ;
--      les lignes de M archivées par le bouton ne sont plus lues par le robot de lecture (sinon il ne poserait jamais les lignes d'un PDF suivant). Aucune vue ni fonction redéfinie pour cela.
--   3. factures_defaire_meme(M, A) : le clic, en une transaction.
--   4. v_factures_meme_confirmees : les « Oui » en vigueur ; « a_defaire » (le bouton) n'est écrit que là.
--   5. Les DEUX cadenas des lignes lues s'ouvrent pour ce seul bouton : le déclencheur « reflet » (012) de cette table (sa fonction ne change pas) et, SEULE fonction existante redéfinie,
--      lignes_facture_lues_verrou (corps de 140 mot pour mot, une branche « 198 »). La porte reçoit le droit d'écrire la SEULE colonne archive_le des
--      lignes lues, et le verrou le lui refuse partout sauf pour ce bouton : marque app.defaire_meme, voie d'une personne, annulation écrite dans CETTE transaction.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.factures_confirmer_meme(uuid, uuid)') is null or to_regprocedure('public.facture_meme_confirmee(uuid)') is null
     or to_regprocedure('public.facture_main_faire_compter(uuid)') is null or to_regprocedure('public.ligne_lue_touchee(uuid)') is null
     or to_regprocedure('public.annuler_rejet_facture(uuid, text, text, uuid)') is null or to_regclass('public.factures_meme_refus') is null
     or to_regclass('public.v_factures_meme_montants') is null then
    raise exception '198 demande les migrations 113, 121, 128, 140, 189, 191 et 193';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La trace (ajout seul, jamais d'effacement)
create table if not exists public.factures_meme_defaits (
  id uuid primary key default gen_random_uuid(),
  confirmation_id uuid not null,
  manuelle_id uuid not null,
  autre_id uuid not null,
  scan_id uuid not null,
  dernier_rang bigint not null
);
select public.poser_socle('factures_meme_defaits');
alter table public.factures_meme_defaits drop constraint if exists factures_meme_defaits_confirmation_fk;
alter table public.factures_meme_defaits add constraint factures_meme_defaits_confirmation_fk
  foreign key (espace_id, confirmation_id) references public.factures_meme_confirmes (espace_id, id);
alter table public.factures_meme_defaits drop constraint if exists factures_meme_defaits_manuelle_fk;
alter table public.factures_meme_defaits add constraint factures_meme_defaits_manuelle_fk foreign key (espace_id, manuelle_id) references public.factures_identite (espace_id, id);
alter table public.factures_meme_defaits drop constraint if exists factures_meme_defaits_autre_fk;
alter table public.factures_meme_defaits add constraint factures_meme_defaits_autre_fk foreign key (espace_id, autre_id) references public.factures_identite (espace_id, id);
alter table public.factures_meme_defaits drop constraint if exists factures_meme_defaits_scan_fk;
alter table public.factures_meme_defaits add constraint factures_meme_defaits_scan_fk foreign key (espace_id, scan_id) references public.factures_scans (espace_id, id);
create unique index if not exists factures_meme_defaits_une on public.factures_meme_defaits (espace_id, confirmation_id);
create index if not exists factures_meme_defaits_saisie_idx on public.factures_meme_defaits (espace_id, manuelle_id);
drop trigger if exists factures_meme_defaits_ajout_seul on public.factures_meme_defaits;
create trigger factures_meme_defaits_ajout_seul before update on public.factures_meme_defaits for each row execute function public.ajout_seul();
drop trigger if exists ab_factures_meme_defaits_garde on public.factures_meme_defaits;
create trigger ab_factures_meme_defaits_garde before insert on public.factures_meme_defaits for each row execute function public.facture_main_garde();

-- ------------------------------------------------------------------ 2. Ce que plus personne ne lit (règles RESTRICTIVES : elles s'ajoutent à la règle de l'espace)
-- VITESSE (tests 47, 48 et 50) : « cette facture a-t-elle une annulation ? » est une liste calculée UNE fois par lecture (« not in » sans lien avec la ligne) ; la partie qui regarde
-- le rang et la référence du scan n'est jouée que pour les scans de ces saisies-là. Un « not exists » seul était rejoué pour chaque scan lu.
-- L'espace est redit DANS la règle : sinon la base ne peut plus se servir de l'index (espace, facture) et parcourt tout l'index à chaque facture de la liste.
drop policy if exists factures_scans_defaits on public.factures_scans;
create policy factures_scans_defaits on public.factures_scans as restrictive for select using (factures_scans.espace_id = public.espace_courant() and (
  factures_scans.facture_id is null
  or factures_scans.facture_id not in (select d.manuelle_id from public.factures_meme_defaits d)
  or not exists (select 1 from public.factures_meme_defaits d
                  where d.espace_id = factures_scans.espace_id and d.manuelle_id = factures_scans.facture_id
                    and (factures_scans.rang <= d.dernier_rang or left(factures_scans.source_ref, 36) = d.scan_id::text))));
drop policy if exists factures_meme_confirmes_defaits on public.factures_meme_confirmes;
create policy factures_meme_confirmes_defaits on public.factures_meme_confirmes as restrictive for select using (
  factures_meme_confirmes.espace_id = public.espace_courant() and factures_meme_confirmes.id not in (select d.confirmation_id from public.factures_meme_defaits d));
drop policy if exists lignes_facture_lues_defaites on public.lignes_facture_lues;
create policy lignes_facture_lues_defaites on public.lignes_facture_lues as restrictive for select to robot_lecture using (
  lignes_facture_lues.espace_id = public.espace_courant()
  and (archive_le is null or lignes_facture_lues.facture_id not in (select d.manuelle_id from public.factures_meme_defaits d)));
-- Une saisie peut recevoir plus tard un vrai « Oui » avec une AUTRE facture. Même nom : un rejeu de 128 ne recrée pas l'ancien.
do $$ begin
  if exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'factures_meme_confirmes_une_par_saisie' and indexdef not like '%autre_id%') then
    drop index public.factures_meme_confirmes_une_par_saisie;
  end if;
end $$;
create unique index if not exists factures_meme_confirmes_une_par_saisie on public.factures_meme_confirmes (espace_id, manuelle_id, autre_id);

-- ------------------------------------------------------------------ 3. Le verrou des lignes lues : corps de 140 mot pour mot, plus la branche « 198 »
create or replace function public.lignes_facture_lues_verrou() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_defaire boolean := false;   -- 198
begin
  if tg_op = 'UPDATE' and new.facture_id <> old.facture_id then
    raise exception 'Une ligne ne change pas de facture';
  end if;
  -- 198 : début de la branche (la porte n'écrit JAMAIS sur une ligne lue, sauf pour l'archiver par « Ce sont deux factures différentes » ; en deux étages : un robot ne prépare
  -- jamais les appels du second)
  if tg_op = 'UPDATE' and current_user = 'porte' then
    if nullif(current_setting('app.defaire_meme', true), '') = new.facture_id::text and old.archive_le is null and new.archive_le is not null then
      if public.facture_main_voie_permise() then
        v_defaire := exists (select 1 from public.factures_meme_defaits d where d.manuelle_id = new.facture_id and d.cree_le = now());
      end if;
    end if;
    if not v_defaire then
      -- Le même refus qu'avant 198 (la porte n'avait aucun droit d'écriture ici) : même code, même début de message.
      raise exception 'permission denied for table lignes_facture_lues (la porte n''archive une ligne lue que par « Ce sont deux factures différentes »)' using errcode = '42501';
    end if;
  end if;
  -- 198 : fin de la branche
  -- 140 : la relecture par le code (relecture_code_remplacer_lignes) pose app.relecture_code = cette facture, le temps de remplacer ses lignes (local à la transaction).
  if not v_defaire and public.statut_de_facture(new.facture_id) <> 'a_valider'   -- 198 : « not v_defaire and »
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

-- Le second cadenas de cette table (012 : « un reflet ne s'écrit que par le robot qui recopie ») : sa FONCTION ne change pas ; son déclencheur, SUR CETTE SEULE TABLE, s'efface pour
-- l'archivage fait par la porte sous la marque du bouton. Le verrou ci-dessus passe AVANT (ordre des noms) et exige alors tout le reste (voie d'une personne, annulation écrite).
drop trigger if exists ab_reflet_robot_seulement on public.lignes_facture_lues;
create trigger ab_reflet_robot_seulement before insert or update on public.lignes_facture_lues for each row
  when (not coalesce(current_user = 'porte' and new.archive_le is not null and nullif(current_setting('app.defaire_meme', true), '') = new.facture_id::text, false))
  execute function public.reflet_robot_seulement();

-- ------------------------------------------------------------------ 4. Le clic
create or replace function public.factures_defaire_meme(p_manuelle_id uuid, p_autre_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_n integer; v_c public.factures_meme_confirmes%rowtype; v_dec public.factures_decisions%rowtype;
  v_statut_a public.statut_facture; v_rang bigint; v_lignes integer := 0; v_champ text; v_valeur text; v_remis text[] := array[]::text[];
  v_retour text := 'inchangee'; v_raison_a text; v_raison_m text; v_detail text; v_r jsonb; v_trace jsonb;
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Ce choix se fait à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_qui is null or not public.est_personne_valide(v_qui) then
    raise exception 'Ce choix demande une personne connue de cet espace' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_manuelle_id is null or p_autre_id is null or p_manuelle_id = p_autre_id then
    raise exception 'Aucun « Oui » à annuler pour ces deux factures' using errcode = 'P0001', detail = 'couple_inconnu';
  end if;
  -- Les deux identités dans l'ordre de leur identifiant (comme le « Oui »), puis le verrou du fournisseur. Un double clic attend ici, puis voit l'annulation écrite.
  perform 1 from public.factures_identite i where i.id in (p_manuelle_id, p_autre_id) order by i.id for update;
  get diagnostics v_n = row_count;
  if v_n <> 2 then
    raise exception 'Aucun « Oui » à annuler pour ces deux factures' using errcode = 'P0001', detail = 'couple_inconnu';
  end if;
  perform public.facture_meme_verrou(array[public.fournisseur_facture_ia(p_manuelle_id), (select i.fournisseur_id from public.factures_identite i where i.id = p_manuelle_id)]);
  select c.* into v_c from public.factures_meme_confirmes c where c.manuelle_id = p_manuelle_id and c.autre_id = p_autre_id;
  if not found then
    if exists (select 1 from public.factures_meme_defaits d where d.manuelle_id = p_manuelle_id and d.autre_id = p_autre_id) then
      return jsonb_build_object('ok', true, 'deja_fait', true, 'facture_id', p_manuelle_id, 'recue_id', p_autre_id);
    end if;
    raise exception 'Aucun « Oui » à annuler pour ces deux factures' using errcode = 'P0001', detail = 'couple_inconnu';
  end if;
  if public.statut_de_facture(p_manuelle_id) = 'refusee' then
    raise exception 'La saisie à la main est rejetée' using errcode = 'P0001', detail = 'saisie_rejetee';
  end if;
  v_statut_a := public.statut_de_facture(p_autre_id);
  select d.* into v_dec from public.factures_decisions d where d.facture_id = p_autre_id order by d.rang desc limit 1;
  if v_statut_a = 'refusee' and not (v_dec.original_id is not distinct from p_manuelle_id and v_dec.motif_type = 'doublon') then
    raise exception 'La facture reçue a été rejetée pour une autre raison' using errcode = 'P0001', detail = 'recue_rejetee_autrement';
  end if;
  if exists (select 1 from public.factures_identite i where i.id in (p_manuelle_id, p_autre_id) and i.archive_le is not null) then
    raise exception 'Cette facture est archivée' using errcode = 'P0001', detail = 'facture_archivee';
  end if;
  -- Une personne a travaillé sur les lignes de la saisie depuis le « Oui » : on ne perd pas ce travail en silence.
  if exists (select 1 from public.lignes_facture_lues l where l.facture_id = p_manuelle_id and l.archive_le is null and public.ligne_lue_touchee(l.id) is not null)
     or exists (select 1 from public.lignes_facture_corrigees k where k.facture_id = p_manuelle_id and k.ajoutee_a_la_main)
     or exists (select 1 from public.contestations k where k.facture_id = p_manuelle_id)
     or exists (select 1 from public.decisions_hausses d where d.facture_origine_id = p_manuelle_id
                   or d.ligne_origine_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_manuelle_id))
     or exists (select 1 from public.achats_bl_liens b where b.facture_id = p_manuelle_id) then
    raise exception 'Des lignes de la saisie ont été travaillées à la main' using errcode = 'P0001', detail = 'travail_sur_les_lignes';
  end if;

  -- La trace d'abord : à partir d'ici les scans de la saisie et la confirmation ne sont plus lus.
  select coalesce(max(s.rang), 0) into v_rang from public.factures_scans s where s.facture_id = p_manuelle_id;
  perform set_config('app.facture_main_porte', '1', true);
  insert into public.factures_meme_defaits (confirmation_id, manuelle_id, autre_id, scan_id, dernier_rang) values (v_c.id, p_manuelle_id, p_autre_id, v_c.scan_id, v_rang);
  perform set_config('app.facture_main_porte', '', true);

  -- Les lignes lues de ce PDF et leurs liens d'articles sont ARCHIVÉS.
  perform set_config('app.defaire_meme', p_manuelle_id::text, true);
  perform set_config('app.rattachement_interne', p_manuelle_id::text, true);
  update public.lignes_facture_articles a set archive_le = now()
   where a.archive_le is null and a.ligne_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_manuelle_id and l.archive_le is null);
  update public.lignes_facture_lues set archive_le = now() where facture_id = p_manuelle_id and archive_le is null;
  get diagnostics v_lignes = row_count;
  perform set_config('app.defaire_meme', '', true);
  perform set_config('app.rattachement_interne', '', true);

  -- « Prendre la valeur du PDF » : la dernière valeur tapée est reposée.
  foreach v_champ in array array['date_facture', 'montant_ht', 'montant_tva', 'montant_ttc'] loop
    if (select c.genre from public.factures_corrections c where c.facture_id = p_manuelle_id and c.champ = v_champ and c.ligne_id is null order by c.rang desc limit 1) = 'retour_lue' then
      select c.valeur into v_valeur from public.factures_corrections c
       where c.facture_id = p_manuelle_id and c.champ = v_champ and c.ligne_id is null and c.genre = 'correction' and c.valeur is not null order by c.rang desc limit 1;
      if found then
        perform public.corriger_champ(p_manuelle_id, v_champ, v_valeur, 'information_du_fournisseur');
        v_remis := array_append(v_remis, v_champ);
      end if;
    end if;
  end loop;
  -- La saisie n'a plus de lecture : un numéro que la fiche aurait pris dans le PDF est rendu (chaque fonction ne fait rien hors de son statut).
  if (select i.numero_normalise from public.factures_identite i where i.id = p_manuelle_id) is not null then
    perform public.factures_recaler_cles(p_manuelle_id);
    perform public.recaler_numero_facture_validee(p_manuelle_id);
  end if;

  -- « Non, ce sont deux factures », mémorisé AVANT de toucher à la facture reçue.
  perform set_config('app.facture_main_porte', '1', true);
  insert into public.factures_meme_refus (manuelle_id, autre_id) values (p_manuelle_id, p_autre_id) on conflict (espace_id, manuelle_id, autre_id) do nothing;
  perform set_config('app.facture_main_porte', '', true);

  if v_statut_a = 'refusee' then
    v_r := public.annuler_rejet_facture(p_autre_id, 'Ce sont deux factures différentes : le « Oui, c''est la même facture » est annulé.', v_qui);
    v_retour := v_r ->> 'retour';
    v_raison_a := v_r ->> 'raison';
  end if;
  -- La saisie qui ne comptait pas encore : comme après un « Non ». Un refus n'annule jamais le clic.
  if public.statut_de_facture(p_manuelle_id) = 'a_valider' then
    begin
      v_raison_m := public.facture_main_faire_compter(p_manuelle_id);
    exception
      when unique_violation then v_raison_m := 'doublon_meme_numero';
      when raise_exception then
        get stacked diagnostics v_detail = pg_exception_detail;
        if coalesce(v_detail, '') !~ '^[a-z_]{1,60}$' then raise; end if;
        v_raison_m := v_detail;
    end;
  end if;

  v_trace := jsonb_build_object('quoi', 'deux factures différentes', 'scans_caches', true, 'lignes_archivees', v_lignes, 'champs_remis', to_jsonb(v_remis), 'recue_retour', v_retour);
  perform public.journaliser_modification('factures', p_manuelle_id, 'modification', v_qui, public.personne_id(v_qui), jsonb_build_object('autre_facture_id', p_autre_id, 'scan_id', v_c.scan_id), v_trace);
  perform public.journaliser_modification('factures', p_autre_id, 'modification', v_qui, public.personne_id(v_qui), jsonb_build_object('autre_facture_id', p_manuelle_id, 'statut', v_statut_a), v_trace);

  return jsonb_build_object('ok', true, 'deja_fait', false, 'facture_id', p_manuelle_id, 'recue_id', p_autre_id, 'recue_retour', v_retour, 'recue_raison', v_raison_a,
                            'saisie_compte', public.statut_de_facture(p_manuelle_id) = 'acceptee', 'saisie_raison', v_raison_m,
                            'lignes_archivees', v_lignes, 'champs_remis', to_jsonb(v_remis));
end $$;
comment on function public.factures_defaire_meme(uuid, uuid) is '« Ce sont deux factures différentes » : annule un « Oui, c''est la même facture » sans rien supprimer (198). Voie d''une personne.';

-- ------------------------------------------------------------------ 5. Les « Oui » en vigueur (LA condition du bouton est ici)
create or replace view public.v_factures_meme_confirmees with (security_invoker = true) as
select c.espace_id, c.manuelle_id, c.autre_id, c.cree_le as confirme_le,
       public.statut_de_facture(c.manuelle_id) as statut_manuelle, public.statut_de_facture(c.autre_id) as statut_autre,
       public.statut_de_facture(c.manuelle_id) <> 'refusee' and public.statut_de_facture(c.autre_id) <> 'acceptee' as a_defaire,
       f.date_facture, f.montant_ht, f.montant_ttc   -- ce que dit la saisie (la phrase du bandeau)
  from public.factures_meme_confirmes c
  join public.factures f on f.id = c.manuelle_id;

-- ------------------------------------------------------------------ 6. Les droits (007 redonne tout à chaque rejeu : repris à CHAQUE passage)
revoke all on public.factures_meme_defaits from public, porte, robot_reflets, indicateurs, robot_lecture, robot_courrier;
grant select, insert on public.factures_meme_defaits to porte;   -- écrite par la fonction du clic (droits de l'appelant) ; le cadenas refuse le reste
-- Les règles de lecture ci-dessus lisent la table avec les droits de QUI LIT : les rôles qui lisent les scans, les confirmations ou les lignes reçoivent ces seules colonnes.
grant select (espace_id, confirmation_id, manuelle_id, scan_id, dernier_rang) on public.factures_meme_defaits to robot_lecture, robot_reflets, indicateurs;
grant update (archive_le) on public.lignes_facture_lues to porte;   -- fermé par le verrou à tout autre chemin que ce bouton
revoke all on public.v_factures_meme_confirmees from public, porte, robot_reflets, indicateurs, robot_lecture, robot_courrier;
grant select on public.v_factures_meme_confirmees to porte;
revoke all on function public.factures_defaire_meme(uuid, uuid) from public, porte, robot_reflets, indicateurs, robot_lecture, robot_courrier;
grant execute on function public.factures_defaire_meme(uuid, uuid) to porte;

-- ------------------------------------------------------------------ 7. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('factures_meme_defaits', 'source', null, null, false,
   'La trace de « Ce sont deux factures différentes » : quel « Oui, c''est la même facture » a été annulé (qui, quand, par où).',
   'Une ligne par confirmation annulée (la clé est cette confirmation) ; écrite seulement par la fonction du bouton, en ajout seul.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_socle('factures_meme_defaits');
select public.poser_liste_tables_journal();
select public.poser_par_ou('factures_meme_defaits');
select public.poser_id_fige('factures_meme_defaits');
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Ce choix se fait sur la fiche de la facture reçue (ou par l''assistant).'
 where objet = 'factures_meme_defaits';
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select 'factures_meme_defaits', c, 'saisi', 'non', 'L''annulation d''une confirmation ne se modifie pas : elle est gardée telle quelle.', true
  from unnest(array['confirmation_id', 'manuelle_id', 'autre_id', 'scan_id', 'dernier_rang', 'archive_le']) c
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
  ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
