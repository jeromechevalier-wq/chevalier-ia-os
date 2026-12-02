-- 019 : les IBAN déclarés FAUX, et le type de chaque retrait de vérification d'un IBAN (Achats, PR A15-1, décisions de Jérôme du 28/11/2026).
-- Nom générique (décision A19 du 28/11/2026) : ibans_faux, aucun mot du métier.
-- PLAN : pas encore appliquée à la base de la maison d'essai (geste séparé, fait APRÈS la fusion de la PR, avec n8n arrêté).
--
-- Décisions de Jérôme (28/11/2026) :
--   - plusieurs IBAN vérifiés actifs permis pour un même fournisseur ; chaque IBAN nouveau reste une alerte tant qu'il n'est pas vérifié ;
--   - lexique IBAN (docs/consignes-ui.md, « Lexique IBAN ») : états « IBAN vérifié / IBAN à vérifier / IBAN suspect / IBAN faux »,
--     « ancien IBAN » quand le fournisseur a simplement changé de banque ; boutons « L'IBAN est exact / L'IBAN est faux / Le fournisseur a
--     changé d'IBAN » ; questions « Qui as-tu appelé, et à quel numéro ? » et « Pourquoi cet IBAN est-il faux ? » ;
--   - « L'IBAN est faux » n'envoie AUCUN e-mail (on ne sait pas qui est le gérant quand l'espace a plusieurs utilisateurs) ;
--   - une porte par action : les trois gestes passent par le service des Achats (functions/src/base/achats-base.js) ; la règle est ICI.
--
-- Ce que fait ce fichier :
--   1. table ibans_faux (source, AJOUT SEUL) : « telle personne a déclaré cet IBAN faux pour ce fournisseur, avec cette raison » ;
--      pas d'unicité sur l'IBAN : deux personnes peuvent le déclarer faux, la plus récente fait foi ;
--   2. le TYPE d'un retrait de vérification (ibans_confirmes.motif_revocation_type, colonne de 009 que revoquer_iban de 005 n'écrivait
--      jamais) : un déclencheur le pose quand revoque_le passe de vide à rempli, d'après le réglage local app.revocation_iban_type
--      (« non_precise » sans réglage : l'ancienne voie, n8n, garde son sens « suspect ») ;
--   3. revoquer_iban_type(id, motif, type, qui) : contrôle le type (liste_motifs_revocation_iban() de 009), pose le réglage et appelle
--      revoquer_iban de 005, LA règle, écrite une seule fois (005 n'est pas redéfinie ici : tout rejeu de 005 l'écraserait en silence) ;
--   4. declarer_iban_faux(fournisseur, iban, facture, réponse, qui) : ajoute la déclaration et, si cet IBAN est vérifié et actif pour
--      ce fournisseur, retire la vérification dans la même transaction (type « autre », motif « IBAN faux : <réponse> ») ;
--   5. confirmer_iban (005, inchangée) refuse ensuite cet IBAN : déclencheur avant insertion sur ibans_confirmes, refus « iban_declare_faux ».
--      Un IBAN déclaré faux par erreur le reste (ajout seul) : aucun retour en arrière dans cette PR (question 2 de la PR, défaut appliqué) ;
--   6. registre, listes fermées, droits, mode d'emploi (nouvelle phrase du cadenas des IBAN, écrite ici une fois).
-- Aucune ligne existante n'est réécrite : les retraits déjà faits gardent leur type (vide ou « non_precise » ; l'écran les dit « suspects »).
--
-- Application sur la vraie base : UNE fois, avec le compte propriétaire des tables (le même que 001-018), en une transaction
-- (psql -1, lock_timeout=5s). Verrous pris d'ABORD, journal en premier : journal_modifications en AccessExclusive (toute écriture de n8n
-- attend la fin) ; à la 1re application, ibans_confirmes, fournisseurs et factures_identite en ShareRowExclusive (les lectures passent).
-- Au rejeu : journal_modifications, et ibans_faux elle-même en AccessExclusive (poser_socle et « drop trigger … on ibans_faux » : sa propre
-- table, verrou court) ; les déclencheurs et clés déjà posés sur les tables existantes ne sont pas refaits. Si n8n écrit à cet instant, 019
-- attend 5 s puis s'annule sans rien appliquer : on relance. Tout rejeu des migrations va jusqu'à la DERNIÈRE (013 rejouée seule
-- remet l'ancienne phrase du cadenas des IBAN ; 007 rejouée seule redonne des droits larges sur ibans_faux).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.ibans_confirmes') is null then
    raise exception '019 demande la migration 004';
  end if;
  if to_regprocedure('public.liste_motifs_revocation_iban()') is null or to_regprocedure('public.remplir_mode_emploi()') is null then
    raise exception '019 demande les migrations 009 et 013';
  end if;
end $$;

-- Les verrous d'abord, sans rien tenir d'autre (le journal en premier) : la migration attend n8n sans rien lui bloquer.
-- Dans un bloc « do » : tester.js joue les migrations sans transaction, où « lock table » seul serait refusé.
do $$ begin
  lock table public.journal_modifications in access exclusive mode;
  if to_regclass('public.ibans_faux') is null then
    lock table public.ibans_confirmes, public.fournisseurs, public.factures_identite in share row exclusive mode;
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La table des IBAN déclarés faux (ajout seul)
create table if not exists public.ibans_faux (
  id uuid primary key default gen_random_uuid(),
  fournisseur_id uuid not null,
  siren text not null check (siren ~ '^[0-9]{9}$'),
  iban text not null check (iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$' and public.iban_valide(iban)),
  facture_id uuid,
  reponse text not null check (char_length(btrim(reponse)) between 3 and 500),
  declare_par text not null check (char_length(btrim(declare_par)) > 0),
  declare_le timestamptz not null default now()
);
select public.poser_socle('ibans_faux');
-- Clés étrangères APRÈS poser_socle (unicité (espace_id, id) des tables visées : même espace garanti), ajoutées SEULEMENT si elles
-- manquent (au rejeu, un « drop » prendrait un verrou AccessExclusive sur fournisseurs et factures_identite). facture_id vide : non vérifiée.
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.ibans_faux'::regclass and conname = 'ibans_faux_fournisseur_fk') then
    alter table public.ibans_faux add constraint ibans_faux_fournisseur_fk
      foreign key (espace_id, fournisseur_id) references public.fournisseurs (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.ibans_faux'::regclass and conname = 'ibans_faux_facture_fk') then
    alter table public.ibans_faux add constraint ibans_faux_facture_fk
      foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
  end if;
end $$;
create index if not exists ibans_faux_iban_idx on public.ibans_faux (espace_id, iban);
create index if not exists ibans_faux_fournisseur_idx on public.ibans_faux (espace_id, fournisseur_id);

-- Ajout seul : une déclaration ne se modifie pas (la suppression est déjà refusée par le socle).
drop trigger if exists ibans_faux_ajout_seul on public.ibans_faux;
create trigger ibans_faux_ajout_seul before update on public.ibans_faux for each row execute function public.ajout_seul();
-- L'heure de la déclaration est posée par la base, jamais par la requête.
create or replace function public.ibans_faux_heure() returns trigger
language plpgsql as $$
begin
  new.declare_le := now();
  return new;
end $$;
drop trigger if exists ab_ibans_faux_heure on public.ibans_faux;
create trigger ab_ibans_faux_heure before insert on public.ibans_faux for each row execute function public.ibans_faux_heure();

-- ------------------------------------------------------------------ 2. Le type d'un retrait de vérification
-- Posé quand revoque_le passe de vide à rempli (revoquer_iban de 005), d'après le réglage LOCAL à la transaction app.revocation_iban_type
-- (posé par revoquer_iban_type) ; sans réglage : « non_precise ». La liste fermée de 009 (ibans_confirmes_motif_revocation_type_liste)
-- refuse toute autre valeur. Ce déclencheur passe AVANT ibans_confirmes_garde (ordre alphabétique) : la garde ne regarde pas cette colonne.
create or replace function public.ibans_confirmes_type_revocation() returns trigger
language plpgsql as $$
begin
  if old.revoque_le is null and new.revoque_le is not null then
    new.motif_revocation_type := coalesce(nullif(current_setting('app.revocation_iban_type', true), ''), 'non_precise');
  end if;
  return new;
end $$;

-- Un IBAN déclaré faux pour ce SIREN ne se vérifie plus (confirmer_iban de 005, et toute insertion directe).
create or replace function public.ibans_confirmes_pas_faux() returns trigger
language plpgsql as $$
begin
  if exists (select 1 from public.ibans_faux x where x.iban = new.iban and x.siren = new.siren) then
    raise exception 'Cet IBAN a été déclaré faux : il ne peut pas être vérifié' using errcode = 'P0001', detail = 'iban_declare_faux';
  end if;
  return new;
end $$;

-- Déclencheurs sur une table EXISTANTE : créés seulement s'ils manquent (un « drop trigger » au rejeu prendrait un verrou AccessExclusive
-- sur ibans_confirmes et bloquerait même les lectures de n8n). Une définition changée plus tard passe par « create or replace function ».
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.ibans_confirmes'::regclass and tgname = 'ab_iban_type_revocation') then
    create trigger ab_iban_type_revocation before update on public.ibans_confirmes
      for each row execute function public.ibans_confirmes_type_revocation();
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.ibans_confirmes'::regclass and tgname = 'ac_iban_pas_faux') then
    create trigger ac_iban_pas_faux before insert on public.ibans_confirmes
      for each row execute function public.ibans_confirmes_pas_faux();
  end if;
end $$;

-- ------------------------------------------------------------------ 3. Retirer une vérification avec son type
-- « Le fournisseur a changé d'IBAN » : type iban_change (l'écran dira « ancien IBAN ») ; « L'IBAN est faux » : type autre.
-- Toute la règle (personne obligatoire, motif de 3 à 500 caractères, verrou sur l'IBAN, déjà retirée, journal, statut du fournisseur)
-- reste dans revoquer_iban de 005 : ce fichier ne la recopie pas.
create or replace function public.revoquer_iban_type(p_id uuid, p_motif text, p_type text, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
begin
  if p_type is null or not (p_type = any (public.liste_motifs_revocation_iban())) then
    raise exception 'Type de changement d''IBAN inconnu' using errcode = 'P0001', detail = 'type_revocation_inconnu';
  end if;
  perform set_config('app.revocation_iban_type', p_type, true);
  perform public.revoquer_iban(p_id, p_motif, p_qui, p_qui_id);
  perform set_config('app.revocation_iban_type', '', true);
end $$;

-- ------------------------------------------------------------------ 4. Déclarer un IBAN faux
-- Refus (P0001, detail) : qui_obligatoire, iban_invalide, reponse_obligatoire, fournisseur_introuvable, fournisseur_sans_siren,
-- facture_introuvable, facture_iban_different, facture_fournisseur_different. Rend l'identifiant de la déclaration.
create or replace function public.declarer_iban_faux(p_fournisseur_id uuid, p_iban text, p_facture_id uuid, p_reponse text, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare
  v_iban text := upper(regexp_replace(coalesce(p_iban, ''), '[^A-Za-z0-9]', '', 'g'));
  v_reponse text := btrim(coalesce(p_reponse, ''));
  v_four public.fournisseurs%rowtype;
  v_f public.factures%rowtype;
  v_actif uuid;
  v_id uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'IBAN faux : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if not public.iban_valide(v_iban) then
    raise exception 'Cet IBAN n''est pas valide (il a peut-être été mal lu)' using errcode = 'P0001', detail = 'iban_invalide';
  end if;
  if char_length(v_reponse) < 3 or char_length(v_reponse) > 500 then
    raise exception 'Dis pourquoi cet IBAN est faux (de 3 à 500 caractères)' using errcode = 'P0001', detail = 'reponse_obligatoire';
  end if;
  -- Même verrou que confirmer_iban (005) : une vérification et une déclaration du même IBAN ne se croisent jamais.
  perform pg_advisory_xact_lock(hashtextextended('iban:' || public.espace_obligatoire() || ':' || v_iban, 0));
  if p_facture_id is not null then
    perform 1 from public.factures_identite where id = p_facture_id for share;
  end if;
  select * into v_four from public.fournisseurs f where f.id = p_fournisseur_id for update;
  if not found then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  if v_four.siren is null then
    raise exception 'Ce fournisseur n''a pas de SIREN connu' using errcode = 'P0001', detail = 'fournisseur_sans_siren';
  end if;
  if p_facture_id is not null then
    select * into v_f from public.factures f where f.id = p_facture_id;
    if not found then
      raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
    end if;
    if v_f.iban_normalise is distinct from v_iban then
      raise exception 'L''IBAN de cette facture n''est pas celui-ci' using errcode = 'P0001', detail = 'facture_iban_different';
    end if;
    if v_f.fournisseur_siren is distinct from v_four.siren then
      raise exception 'Cette facture n''est pas celle de ce fournisseur' using errcode = 'P0001', detail = 'facture_fournisseur_different';
    end if;
  end if;
  insert into public.ibans_faux (fournisseur_id, siren, iban, facture_id, reponse, declare_par)
  values (v_four.id, v_four.siren, v_iban, p_facture_id, v_reponse, btrim(p_qui))
  returning id into v_id;
  perform public.journaliser_modification('ibans_faux', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('fournisseur_id', v_four.id, 'siren', v_four.siren, 'iban', v_iban, 'facture_id', p_facture_id, 'reponse', v_reponse));
  -- Une vérification active de cet IBAN pour ce fournisseur est retirée dans la même transaction.
  select c.id into v_actif from public.ibans_confirmes c where c.iban = v_iban and c.siren = v_four.siren and c.revoque_le is null;
  if v_actif is not null then
    perform public.revoquer_iban_type(v_actif, left('IBAN faux : ' || v_reponse, 500), 'autre', p_qui, p_qui_id);
  end if;
  perform public.recalculer_statut_fournisseur(v_four.id, p_qui, p_qui_id);
  return v_id;
end $$;

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 5. Registre et listes (comme 015 et 016 : PAS de poser_listes_fermees())
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication) values
  ('ibans_faux', 'source', null, null, false, 'Les IBAN déclarés faux par une personne (avec la raison). Ajout seul.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication;

select public.poser_listes_socle('ibans_faux');
-- La personne qui déclare : un e-mail, jamais un robot seul (comme confirme_par et revoque_par, règle 14).
select public.poser_contrainte_liste('ibans_faux', 'ibans_faux_declare_par_liste', 'public.est_personne_valide(declare_par)');
select public.poser_liste_tables_journal();
select public.poser_par_ou('ibans_faux');
select public.poser_id_fige('ibans_faux');

-- ------------------------------------------------------------------ 6. Droits (posés ici : 019 se joue SEULE), AVANT le mode d'emploi
-- porte : lit et ajoute (jamais de modification : ajout seul) ; robot_reflets (n8n) et indicateurs : lisent seulement. robot_reflets en a
-- besoin : le déclencheur ac_iban_pas_faux lit la table quand n8n vérifie un IBAN par l'ancienne voie.
revoke all on public.ibans_faux from public, porte, robot_reflets, indicateurs;
grant select, insert on public.ibans_faux to porte;
grant select on public.ibans_faux to robot_reflets, indicateurs;

do $$
declare f text;
begin
  foreach f in array array['revoquer_iban_type(uuid, text, text, text, uuid)', 'declarer_iban_faux(uuid, text, uuid, text, text, uuid)',
                           'ibans_faux_heure()', 'ibans_confirmes_type_revocation()', 'ibans_confirmes_pas_faux()'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to porte, robot_reflets, indicateurs', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 7. Le mode d'emploi
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Un IBAN se déclare faux avec le bouton « L''IBAN est faux » de la fiche du fournisseur.'
 where objet = 'ibans_faux';

-- Cas écrits à la main (comme pg_temp.cas de 013, qui n'existe que dans la séance de 013 : celle-ci reçoit le TEXTE de la phrase).
create or replace function pg_temp.cas_019(p_objet text, p_champ text, p_categorie text, p_modifiable text, p_phrase text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values (p_objet, p_champ, p_categorie, p_modifiable, case when p_modifiable = 'oui' then null else p_phrase end, true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;

-- La phrase du cadenas des IBAN avec les mots du lexique (clé « iban_lexique », écrite ici une seule fois ; 013 n'est pas modifiée).
select pg_temp.cas_019('ibans_confirmes', c, case when c = 'iban' then 'comptable' else 'saisi' end, 'non',
         'L''IBAN ne se tape pas ici : il est lu sur les factures, puis vérifié avec « J''ai vérifié / J''ai appelé » (L''IBAN est exact, L''IBAN est faux, Le fournisseur a changé d''IBAN).')
  from unnest(array['fournisseur_id', 'siren', 'iban', 'facture_id', 'moyen_verification', 'moyen_type', 'motif_revocation', 'motif_revocation_type',
                    'revoque_le', 'archive_le']) c;
-- Le SIREN d'une entreprise : phrase inchangée (013).
select pg_temp.cas_019('fournisseurs', 'siren', 'saisi', 'tant_que_vide', public.phrase_mode_emploi('siren_connu'));
-- Une déclaration ne se modifie pas.
select pg_temp.cas_019('ibans_faux', c, case when c = 'iban' then 'comptable' else 'saisi' end, 'non', public.phrase_mode_emploi('ajout_seul'))
  from unnest(array['fournisseur_id', 'siren', 'iban', 'facture_id', 'reponse', 'declare_par', 'declare_le', 'archive_le']) c;

select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
