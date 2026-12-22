-- 138 : le STATUT DES CONTRÔLES des factures à traiter, enregistré par le serveur (PR A1a du chantier « statut des contrôles des factures », 21/12/2026 ; aucun écran, rien d'allumé).
-- PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, après la fusion : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après, dans chaque espace qui a
-- le module Achats ; PUIS le remplissage (scripts/remplir-controles-factures.mjs, essai d'abord). Prérequis : 004 (factures), 027 (fournisseurs.essai), 036 (factures_identite.test),
-- 050 (espace partout), 054 et 058 (rôles robot_courrier et robot_lecture), 075 (lignes corrigées), 083 (acteur robot:routine), 093 (IBAN reconnus), 121 et 128 (factures à la main,
-- « même facture »). Elle ne dépend NI de 135, NI de 136, NI de 137 (numéros pris par d'autres chantiers) : le suivi des migrations (119) a pour clé « numéro + fichier », sans exigence de
-- suite continue ; l'installation à la main d'une migration seule (commande-installation-manuelle.js) ne regarde que son fichier. Un trou de numéro ne gêne donc pas.
-- Aucune ligne existante n'est touchée : trois tables neuves, deux vues, des fonctions, des déclencheurs ; ce qui change sur les tables existantes : UN déclencheur « après écriture »
-- de plus sur chacune des tables sources (il n'ajoute qu'une ligne dans la file, dans la même transaction ; il ne modifie jamais la ligne écrite).
-- Le code marche SANS elle (le serveur dit « pas installé » ; l'écran ne lit rien de neuf tant que l'interrupteur reste sur « ecran ») : pas d'ordre entre installation et mise en ligne.
-- Absent chez les clients de la plateforme (pas de base de données) : ligne dans .github/A-FAIRE.md.
--
-- POURQUOI ENREGISTRER UN RÉSULTAT CALCULÉ (décision du propriétaire du 18/12/2026) : le résultat des contrôles automatiques (pastille rouge / orange / rien) n'était écrit nulle part ;
-- l'écran le recalculait dans le navigateur pour toute la liste à chaque ouverture (lent, non filtrable par le serveur ni par l'assistant). Le CALCUL reste en JavaScript, dans UN
-- seul fichier de règles (js/modules/achatsfactures/controles.js et pastilles.js) : la base ne calcule AUCUN contrôle, elle range le résultat que le serveur lui donne, tel quel.
--
-- Ce que fait ce fichier :
--   1. `factures_controles` : une ligne par facture à traiter : `etat` (aucun, a_verifier, anomalie, non_controle), les deux nombres, la `pastille` (exactement la sortie de
--      niveauPastille, jamais de mots refaits), `version_regle` (VERSION_REGLE de controles.js au calcul), `cle` (la clé du fournisseur au calcul : sert à retrouver l'ancien groupe quand
--      le SIREN ou le nom change), `calcule_le` (dernier calcul) et `pastille_changee_le` (dernier changement de la pastille). Écrite SEULEMENT par `factures_controles_ecrire`.
--      JOURNAL : pas de journal automatique (exception nommée, test 01) ; la fonction écrit elle-même une ligne de journal avant / après QUAND LA PASTILLE CHANGE ; un recalcul qui
--      ne change rien ne met à jour que `calcule_le`, sans ligne de journal (sinon chaque ouverture de la liste remplirait le journal).
--   2. `factures_controles_a_refaire` : la FILE des demandes « à re-contrôler » (ajout seul ; une demande traitée est tamponnée `archive_le`). Portée : `facture` (le serveur en déduit
--      le groupe du fournisseur), `fournisseur` (clé « s:<SIREN> », la même forme que cleFournisseurControles de achatsfactures/pastilles.js) ou `toutes`. Pas de journal automatique
--      (exception nommée : registre technique, il doublerait le journal de chaque écriture de facture).
--   3. `factures_controles_reglage` : une ligne par espace : l'INTERRUPTEUR `controles_factures_source` (`ecran` par défaut = l'écran calcule lui-même comme avant ; `statut` = l'écran
--      lira le statut, PR A2), l'empreinte de l'identité de l'espace (SHA-256, jamais l'identité elle-même) et la version des règles vue au dernier calcul. Journal automatique gardé.
--   4. Les DÉCLENCHEURS des tables sources : chaque écriture qui peut changer une pastille ajoute UNE demande dans la file, DANS LA MÊME TRANSACTION (rien d'oubliable : écran,
--      assistants, n8n, robots, scripts à la main, écritures directes sur les vues). Ils n'ajoutent qu'une ligne (aucun calcul). Déclencheurs « par instruction » : une écriture de
--      100 lignes d'une facture = UNE demande.
--   5. Deux vues : `factures_controles_etat` (la ligne de statut + `demande_en_attente`) et `v_factures_controles_source` (l'interrupteur seul). La vue NE CALCULE PAS « périmé » :
--      c'est le code (achatsfactures/statut-controles.js, statutPerime) qui compare la version et regarde la demande.
--   6. Les fonctions appelées par le serveur (rôle `porte`, voies `ecran` ou `robot:routine` seulement) : écrire le statut, prendre et clore les demandes, demander « toutes »,
--      noter l'empreinte de l'identité ; et `regler_controles_factures_source` (l'interrupteur : écran seulement ; l'identité du titulaire est contrôlée par le serveur).
--
-- DROITS DES DÉCLENCHEURS (DÉCISION PRISE SEUL, écart au brief) : le brief demandait des fonctions de déclencheur « security definer ». La règle C2 de la base (test 01, et 13 autres tests
-- qui comptent les fonctions « security definer » de tout le schéma public) l'interdit, et aucun test ne se désactive. On suit donc le modèle de 108 (déclencheurs de rangement) :
-- AUCUNE fonction « security definer » ; chaque rôle qui écrit une table source (porte, robot_reflets, robot_lecture ; robot_courrier n'en écrit aucune) reçoit le SEUL droit d'AJOUTER dans la file ;
-- une GARDE de la file refuse toute ligne qui ne vient pas d'un déclencheur de la base (pg_trigger_depth) ou d'une fonction de cette migration : un robot ne peut ni lire, ni modifier,
-- ni ajouter à la main une demande. L'espace est celui de la ligne écrite (la base le pose : espace_obligatoire, le même que la ligne source, sécurité par ligne forcée).
--
-- Calculs en base (annoncés) : la vue `factures_controles_etat` fait UNE recherche d'existence (statut ↔ demandes en attente : la même facture, la même clé, ou « toutes ») ; aucune vue
-- imbriquée, aucune valeur « à la date de ». Les déclencheurs ne font qu'insérer.
-- PIÈGE DU REJEU : tout rejeu de 007 redonne des droits à `robot_reflets`, `indicateurs` et `porte` sur toutes les tables : APRÈS TOUT REJEU DE 007, REJOUER 138 (ses « revoke » les retirent).
-- REJEU : tout rejeu va jusqu'à la DERNIÈRE migration. Rejouable (create … if not exists, create or replace, déclencheurs « drop … if exists » puis création, droits recalculés).
-- Retour arrière : scripts/138-revenir.sql (joué par le test 138 ; il retire les déclencheurs et les droits, il ne supprime aucune ligne). Mesure : scripts/138-volume.sql.
-- Prouvée par le test 138_factures_controles.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.factures_identite') is null or to_regclass('public.factures_scans') is null or to_regclass('public.factures_decisions') is null
     or to_regclass('public.factures_corrections') is null or to_regclass('public.lignes_facture_lues') is null or to_regclass('public.lignes_facture_corrigees') is null
     or to_regclass('public.ibans_reconnus') is null or to_regclass('public.factures_a_la_main') is null or to_regclass('public.factures_meme_confirmes') is null
     or not exists (select 1 from pg_attribute where attrelid = 'public.fournisseurs'::regclass and attname = 'essai' and not attisdropped)
     or not exists (select 1 from pg_attribute where attrelid = 'public.factures_identite'::regclass and attname = 'test' and not attisdropped)
     or not ('robot:routine' = any (public.acteurs_sans_personne()))
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '138 demande les migrations 004, 027 (fournisseurs.essai), 036 (factures_identite.test), 075, 083 (robot:routine), 093, 121, 128 et les rôles robot_courrier (054) et robot_lecture (058)';
  end if;
end $$;

-- Le verrou d'abord (la liste des tables du journal est refaite plus bas). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les listes fermées
create or replace function public.liste_controles_etats() returns text[] language sql immutable parallel safe as
  $$ select array['aucun', 'a_verifier', 'anomalie', 'non_controle']::text[] $$;
-- Pourquoi le statut a été calculé la dernière fois.
create or replace function public.liste_controles_raisons() returns text[] language sql immutable parallel safe as
  $$ select array['remplissage', 'apres_ecriture', 'ouverture', 'demande']::text[] $$;
create or replace function public.liste_controles_portees() returns text[] language sql immutable parallel safe as
  $$ select array['facture', 'fournisseur', 'toutes']::text[] $$;
-- D'où vient une demande de la file (la table source, ou le serveur).
create or replace function public.liste_controles_demandes() returns text[] language sql immutable parallel safe as
  $$ select array['facture', 'scan', 'decision', 'correction', 'lignes_lues', 'lignes_corrigees', 'iban_reconnu', 'fournisseur', 'facture_a_la_main', 'meme_facture',
                  'identite_espace', 'version_regle', 'serveur']::text[] $$;
create or replace function public.liste_controles_sources() returns text[] language sql immutable parallel safe as
  $$ select array['ecran', 'statut']::text[] $$;

-- ------------------------------------------------------------------ 2. Le statut : factures_controles
create table if not exists public.factures_controles (
  id uuid primary key default gen_random_uuid(),
  facture_id uuid not null,
  cle text not null,                                   -- la clé du fournisseur au calcul (cleFournisseurControles) : s:<SIREN>, n:<nom>, f:<identifiant>
  etat text not null,
  nb_anomalies integer not null default 0 check (nb_anomalies >= 0),
  nb_a_verifier integer not null default 0 check (nb_a_verifier >= 0),
  pastille jsonb not null,
  version_regle integer not null check (version_regle between 1 and 1000000),
  calcule_le timestamptz not null default now(),
  pastille_changee_le timestamptz not null default now(),
  raison text not null,
  constraint factures_controles_cle_forme check (char_length(cle) between 3 and 300 and cle ~ '^[snf]:' and cle !~ '[[:cntrl:]]'),
  constraint factures_controles_pastille_forme check (jsonb_typeof(pastille) = 'object' and pastille ->> 'niveau' in ('ok', 'neutre', 'danger')
    and jsonb_typeof(pastille -> 'texte') = 'string' and octet_length(pastille::text) <= 20000),
  constraint factures_controles_etat_coherent check ((etat in ('anomalie', 'a_verifier')) = (pastille ->> 'niveau' = 'danger'))
);
-- Sans journal automatique (exception nommée, test 01) : la fonction d'écriture journalise elle-même chaque changement de pastille.
select public.poser_socle('factures_controles', true, false);
create unique index if not exists factures_controles_une_par_facture on public.factures_controles (espace_id, facture_id) where archive_le is null;
create index if not exists factures_controles_cle on public.factures_controles (espace_id, cle) where archive_le is null;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.factures_controles'::regclass and conname = 'factures_controles_facture_id_fk') then
    alter table public.factures_controles add constraint factures_controles_facture_id_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
  end if;
end $$;
comment on table public.factures_controles is 'Le résultat des contrôles automatiques de chaque facture à traiter (pastille rouge, orange, rien, ou contrôles non faits), calculé par le serveur avec les règles de l''écran et rangé tel quel. Écrit seulement par factures_controles_ecrire.';
comment on column public.factures_controles.cle is 'La clé du fournisseur au moment du calcul (s: SIREN, n: nom, f: identifiant de la facture) : retrouve l''ancien groupe quand le SIREN ou le nom change.';
comment on column public.factures_controles.etat is 'aucun, a_verifier (orange), anomalie (rouge) ou non_controle (contrôles non faits : à regarder à la main), d''après la pastille (etatDePastille).';
comment on column public.factures_controles.pastille is 'Exactement la pastille calculée par l''écran (niveauPastille) : niveau, rouge, texte, points, remarque.';
comment on column public.factures_controles.version_regle is 'La version des règles de contrôle au calcul (VERSION_REGLE de controles.js) : différente de la version courante = statut périmé.';
comment on column public.factures_controles.calcule_le is 'Le dernier calcul (même sans changement).';
comment on column public.factures_controles.pastille_changee_le is 'Le dernier changement de la pastille (avec une ligne de journal avant / après).';
comment on column public.factures_controles.raison is 'Pourquoi le dernier calcul : remplissage, apres_ecriture, ouverture, demande.';

create or replace function public.factures_controles_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.controles_par_fonction', true), '') <> 'oui' then
    raise exception 'Le statut des contrôles s''écrit seulement par le serveur' using errcode = 'P0001', detail = 'controles_par_fonction';
  end if;
  if tg_op = 'UPDATE' and new.facture_id is distinct from old.facture_id then
    raise exception 'Le statut ne change pas de facture' using errcode = 'P0001', detail = 'controles_par_fonction';
  end if;
  return new;
end $$;
drop trigger if exists ab_factures_controles_garde on public.factures_controles;
create trigger ab_factures_controles_garde before insert or update on public.factures_controles for each row execute function public.factures_controles_garde();

-- ------------------------------------------------------------------ 3. La file : factures_controles_a_refaire
create table if not exists public.factures_controles_a_refaire (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,          -- ordre sûr : on ne clôt que ce qui a été pris avant la lecture des données
  portee text not null,
  cle text,
  facture_id uuid,
  raison text not null,
  demande_le timestamptz not null default clock_timestamp(),
  constraint factures_controles_a_refaire_portee_coherente check (
       (portee = 'toutes' and cle is null and facture_id is null)
    or (portee = 'fournisseur' and cle is not null and facture_id is null)
    or (portee = 'facture' and cle is null and facture_id is not null)),
  constraint factures_controles_a_refaire_cle_forme check (cle is null or (char_length(cle) between 3 and 300 and cle ~ '^[snf]:' and cle !~ '[[:cntrl:]]'))
);
-- Sans journal automatique (exception nommée, test 01) : registre technique ; chaque écriture de facture est déjà au journal.
select public.poser_socle('factures_controles_a_refaire', true, false);
create index if not exists factures_controles_a_refaire_en_attente on public.factures_controles_a_refaire (espace_id, numero) where archive_le is null;
create index if not exists factures_controles_a_refaire_facture on public.factures_controles_a_refaire (espace_id, facture_id) where archive_le is null and facture_id is not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.factures_controles_a_refaire'::regclass and conname = 'factures_controles_a_refaire_facture_id_fk') then
    alter table public.factures_controles_a_refaire add constraint factures_controles_a_refaire_facture_id_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
  end if;
end $$;
comment on table public.factures_controles_a_refaire is 'La file des demandes « à re-contrôler » : une ligne ajoutée par un déclencheur de la base à chaque écriture qui peut changer une pastille, dans la même transaction. Ajout seul ; une demande traitée est tamponnée (archive_le).';
comment on column public.factures_controles_a_refaire.portee is 'facture (le serveur recalcule le groupe du fournisseur de cette facture), fournisseur (clé s:<SIREN>) ou toutes.';
comment on column public.factures_controles_a_refaire.raison is 'D''où vient la demande (la table source, ou le serveur).';

-- La garde : une demande naît d'un DÉCLENCHEUR de la base (pg_trigger_depth > 1 : la garde elle-même compte pour 1) ou d'une fonction de cette migration (réglage local) ;
-- seule la clôture (archive) se modifie, par la fonction. Un ajout « à la main », même par un rôle qui a le droit d'ajouter (les robots), est refusé.
create or replace function public.factures_controles_a_refaire_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_fonction boolean := coalesce(current_setting('app.controles_par_fonction', true), '') = 'oui';
begin
  if tg_op = 'INSERT' then
    if not (pg_trigger_depth() > 1 or v_fonction) then
      raise exception 'Une demande de re-contrôle naît seulement d''une écriture (déclencheur de la base)' using errcode = 'P0001', detail = 'controles_file_par_base';
    end if;
    return new;
  end if;
  if not v_fonction then
    raise exception 'Une demande de re-contrôle se clôt seulement par le serveur' using errcode = 'P0001', detail = 'controles_file_par_base';
  end if;
  if (to_jsonb(new) - array['archive_le', 'archive_par', 'modifie_le', 'modifie_par', 'par_ou']) is distinct from (to_jsonb(old) - array['archive_le', 'archive_par', 'modifie_le', 'modifie_par', 'par_ou']) then
    raise exception 'Une demande de re-contrôle ne change pas' using errcode = 'P0001', detail = 'controles_file_par_base';
  end if;
  return new;
end $$;
drop trigger if exists ab_factures_controles_a_refaire_garde on public.factures_controles_a_refaire;
create trigger ab_factures_controles_a_refaire_garde before insert or update on public.factures_controles_a_refaire for each row execute function public.factures_controles_a_refaire_garde();

-- ------------------------------------------------------------------ 4. Le réglage : factures_controles_reglage (une ligne par espace)
create table if not exists public.factures_controles_reglage (
  id uuid primary key default gen_random_uuid(),
  controles_factures_source text not null default 'ecran',
  identite_empreinte text check (identite_empreinte is null or identite_empreinte ~ '^[0-9a-f]{64}$'),
  version_regle_vue integer check (version_regle_vue is null or version_regle_vue between 1 and 1000000)
);
select public.poser_socle('factures_controles_reglage');
create unique index if not exists factures_controles_reglage_un_par_espace on public.factures_controles_reglage (espace_id);
comment on table public.factures_controles_reglage is 'Une ligne par espace : l''interrupteur des contrôles des factures (ecran = l''écran calcule lui-même ; statut = l''écran lit le statut enregistré), l''empreinte de l''identité de l''espace et la version des règles vues au dernier calcul.';
comment on column public.factures_controles_reglage.controles_factures_source is 'ecran (défaut : l''écran calcule les contrôles lui-même, comme avant) ou statut (l''écran lit le statut enregistré). Réglé par le titulaire, depuis l''écran.';
comment on column public.factures_controles_reglage.identite_empreinte is 'L''empreinte SHA-256 de l''identité attendue de l''espace au dernier calcul (jamais l''identité elle-même) : différente = tout re-contrôler.';
comment on column public.factures_controles_reglage.version_regle_vue is 'La version des règles de contrôle au dernier calcul : différente = tout re-contrôler.';

create or replace function public.factures_controles_reglage_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.controles_par_fonction', true), '') <> 'oui' then
    raise exception 'Le réglage des contrôles se modifie seulement par ses fonctions' using errcode = 'P0001', detail = 'reglage_par_fonction';
  end if;
  return new;
end $$;
drop trigger if exists ab_factures_controles_reglage_garde on public.factures_controles_reglage;
create trigger ab_factures_controles_reglage_garde before insert or update on public.factures_controles_reglage for each row execute function public.factures_controles_reglage_garde();

-- ------------------------------------------------------------------ 5. Les déclencheurs des tables sources (une insertion dans la file, rien d'autre)
-- Après AJOUT : une demande « facture » par facture distincte écrite (tg_argv[0] = la raison ; tg_argv[1..] = les colonnes qui désignent une facture).
create or replace function public.factures_controles_apres_ajout() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare i integer;
begin
  for i in 1 .. tg_nargs - 1 loop
    insert into public.factures_controles_a_refaire (portee, facture_id, raison)
    select distinct 'facture', (to_jsonb(n) ->> tg_argv[i])::uuid, tg_argv[0] from nouvelles n where to_jsonb(n) ->> tg_argv[i] is not null;
  end loop;
  return null;
end $$;

-- Après MODIFICATION : seulement les lignes qui ont vraiment changé (hors qui / quand / par où et hors les colonnes sans effet sur un contrôle, liste fermée ci-dessous).
-- factures_identite : le chantier n'est lu par aucun contrôle (changer_chantier, relier_chantier : aucune demande).
create or replace function public.factures_controles_apres_modification() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  i integer;
  v_ignorees text[] := array['modifie_le', 'modifie_par', 'par_ou'] || case when tg_table_name = 'factures_identite' then array['chantier_id'] else array[]::text[] end;
begin
  for i in 1 .. tg_nargs - 1 loop
    insert into public.factures_controles_a_refaire (portee, facture_id, raison)
    select distinct 'facture', (to_jsonb(n) ->> tg_argv[i])::uuid, tg_argv[0]
      from nouvelles n join anciennes o on o.id = n.id
     where to_jsonb(n) ->> tg_argv[i] is not null and (to_jsonb(n) - v_ignorees) is distinct from (to_jsonb(o) - v_ignorees);
  end loop;
  return null;
end $$;

-- Fournisseurs : seulement quand le SIREN, le nom ou la case « fournisseur d'essai » change (pas à chaque retouche de la fiche). Avec SIREN : la clé « s:<SIREN> » (l'ancienne ET la
-- nouvelle) ; sans SIREN : « toutes » (on ne sait pas retrouver ses factures en une requête simple : dans le doute, tout).
-- La case « essai » pose TOUJOURS « toutes » (relecture du 22/12) : la vue des factures de test (036) retrouve le fournisseur aussi par l'AGENCE de la facture
-- (etablissements_fournisseur.fournisseur_id), pas seulement par le SIREN ; une facture reliée par son agence n'a pas forcément la clé « s:<SIREN> ». Événement rare.
create or replace function public.factures_controles_apres_fournisseur() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    insert into public.factures_controles_a_refaire (portee, cle, raison)
    select distinct 'fournisseur', 's:' || n.siren, 'fournisseur' from nouvelles n where n.siren is not null;
    insert into public.factures_controles_a_refaire (portee, raison)
    select 'toutes', 'fournisseur' where exists (select 1 from nouvelles n where n.essai);
    return null;
  end if;
  insert into public.factures_controles_a_refaire (portee, cle, raison)
  select distinct 'fournisseur', 's:' || x.siren, 'fournisseur'
    from nouvelles n join anciennes o on o.id = n.id
         cross join lateral (values (n.siren), (o.siren)) x(siren)
   where (n.siren is distinct from o.siren or n.nom is distinct from o.nom or n.essai is distinct from o.essai) and x.siren is not null;
  insert into public.factures_controles_a_refaire (portee, raison)
  select 'toutes', 'fournisseur'
   where exists (select 1 from nouvelles n join anciennes o on o.id = n.id
                  where n.essai is distinct from o.essai
                     or ((n.siren is distinct from o.siren or n.nom is distinct from o.nom) and (n.siren is null or o.siren is null)));
  return null;
end $$;

-- Agences (etablissements_fournisseur) : la vue des factures de test (036) passe par le fournisseur de l'agence. Quand une agence change de fournisseur (rattachée à un autre),
-- les factures de cette agence peuvent changer de « test » : « toutes » (événement rare ; retrouver les factures d'une agence demanderait une requête de plus). Rien pour un ajout :
-- une agence neuve n'a encore aucune facture (la facture qui la cite déclenchera elle-même sa demande).
create or replace function public.factures_controles_apres_etablissement() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  insert into public.factures_controles_a_refaire (portee, raison)
  select 'toutes', 'fournisseur'
   where exists (select 1 from nouvelles n join anciennes o on o.id = n.id where n.fournisseur_id is distinct from o.fournisseur_id);
  return null;
end $$;

-- La pose des déclencheurs (rejouable). Les tables et la colonne qui désigne la facture : la liste qui fait foi est aussi celle du test 138 (A1-2).
do $$
declare
  t record;
begin
  for t in select * from (values
      ('factures_identite', 'facture', array['id']),
      ('factures_scans', 'scan', array['facture_id']),
      ('factures_decisions', 'decision', array['facture_id']),
      ('factures_corrections', 'correction', array['facture_id']),
      ('lignes_facture_lues', 'lignes_lues', array['facture_id']),
      ('lignes_facture_corrigees', 'lignes_corrigees', array['facture_id']),
      ('ibans_reconnus', 'iban_reconnu', array['facture_id']),
      ('factures_a_la_main', 'facture_a_la_main', array['facture_id']),
      ('factures_meme_confirmes', 'meme_facture', array['manuelle_id', 'autre_id'])) as x(nom, raison, colonnes) loop
    execute format('drop trigger if exists zy_controles_ajout on public.%I', t.nom);
    execute format('create trigger zy_controles_ajout after insert on public.%I referencing new table as nouvelles for each statement execute function public.factures_controles_apres_ajout(%s)',
                   t.nom, array_to_string(array(select quote_literal(v) from unnest(array[t.raison] || t.colonnes) v), ', '));
    execute format('drop trigger if exists zy_controles_modification on public.%I', t.nom);
    execute format('create trigger zy_controles_modification after update on public.%I referencing old table as anciennes new table as nouvelles for each statement execute function public.factures_controles_apres_modification(%s)',
                   t.nom, array_to_string(array(select quote_literal(v) from unnest(array[t.raison] || t.colonnes) v), ', '));
  end loop;
end $$;
drop trigger if exists zy_controles_ajout on public.fournisseurs;
create trigger zy_controles_ajout after insert on public.fournisseurs referencing new table as nouvelles for each statement execute function public.factures_controles_apres_fournisseur();
drop trigger if exists zy_controles_modification on public.fournisseurs;
create trigger zy_controles_modification after update on public.fournisseurs referencing old table as anciennes new table as nouvelles for each statement execute function public.factures_controles_apres_fournisseur();
drop trigger if exists zy_controles_modification on public.etablissements_fournisseur;
create trigger zy_controles_modification after update on public.etablissements_fournisseur referencing old table as anciennes new table as nouvelles for each statement execute function public.factures_controles_apres_etablissement();

-- ------------------------------------------------------------------ 6. Les vues
-- La ligne de statut, plus « une demande est en attente » : « toutes » ; une demande « facture » d'une facture SANS statut en vigueur (facture neuve : on ne connaît pas encore
-- son groupe, donc tout le monde est concerné, comme « toutes ») ; la même facture ; la même clé de fournisseur ; une demande « facture » d'une facture du même groupe (lu dans son
-- statut). Écrite en « in » (une seule lecture de la file par requête, pas une recherche par ligne). Reste connu (A1b) : une facture qui change de fournisseur n'est rattachée
-- qu'à son ANCIEN groupe ici (sa propre ligne est bien en attente ; le recalcul par clé d'A1b refait les deux groupes).
create or replace view public.factures_controles_etat with (security_invoker = true) as
with attente as (
  select d.portee, d.cle, d.facture_id from public.factures_controles_a_refaire d where d.archive_le is null
), tout_le_monde as (
  select exists (select 1 from attente a where a.portee = 'toutes')
      or exists (select 1 from attente a where a.portee = 'facture'
                   and not exists (select 1 from public.factures_controles c3 where c3.facture_id = a.facture_id and c3.archive_le is null)) as oui
)
select c.facture_id, c.cle, c.etat, c.nb_anomalies, c.nb_a_verifier, c.pastille, c.version_regle, c.calcule_le, c.pastille_changee_le,
       ((select t.oui from tout_le_monde t)
        or c.facture_id in (select a.facture_id from attente a where a.portee = 'facture')
        or c.cle in (select a.cle from attente a where a.portee = 'fournisseur')
        or c.cle in (select c2.cle from attente a join public.factures_controles c2 on c2.facture_id = a.facture_id and c2.archive_le is null where a.portee = 'facture')) as demande_en_attente
  from public.factures_controles c
 where c.archive_le is null;
comment on view public.factures_controles_etat is 'Le statut des contrôles de chaque facture à traiter, et s''il reste une demande de re-contrôle qui la concerne. « Périmé » se décide dans le code (version des règles, demande en attente), pas ici.';

create or replace view public.v_factures_controles_source with (security_invoker = true) as
select coalesce((select r.controles_factures_source from public.factures_controles_reglage r
                  where r.espace_id = public.espace_courant() and r.archive_le is null order by r.cree_le limit 1), 'ecran') as controles_factures_source
 where public.espace_courant() is not null;
comment on view public.v_factures_controles_source is 'L''interrupteur des contrôles des factures de l''espace : ecran (défaut, l''écran calcule lui-même) ou statut.';

-- ------------------------------------------------------------------ 7. Les fonctions du serveur
-- Voies permises pour écrire le statut et vider la file : l'écran (remplissage par le titulaire, plus tard l'ouverture de la liste) et la routine du serveur. Jamais un assistant, n8n,
-- un robot (le rôle n'a de toute façon pas le droit d'exécuter).
create or replace function public.factures_controles_voie_permise() returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') in ('ecran', 'robot:routine')
$$;

-- factures_controles_ecrire : p_lignes = tableau de { facture_id, cle, etat, nb_anomalies, nb_a_verifier, pastille, version_regle } (1000 au plus). Pour chaque facture :
-- pas de ligne → création (journal) ; pastille, état, nombres ou clé changés → mise à jour, pastille_changee_le (journal avant / après) ; sinon seulement calcule_le, version et raison
-- (AUCUNE ligne de journal). Rend { ok, creees, changees, inchangees }.
create or replace function public.factures_controles_ecrire(p_lignes jsonb, p_raison text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v jsonb; v_facture uuid; v_r public.factures_controles%rowtype; v_trouve boolean;
  v_creees integer := 0; v_changees integer := 0; v_inchangees integer := 0;
  v_cle text; v_etat text; v_pastille jsonb; v_nb_a integer; v_nb_v integer; v_version integer; v_id uuid;
begin
  if not public.factures_controles_voie_permise() then
    raise exception 'Statut des contrôles : écriture réservée au serveur (écran ou routine)' using errcode = 'P0001', detail = 'controles_voie_refusee';
  end if;
  if p_raison is null or not (p_raison = any (public.liste_controles_raisons())) then
    raise exception 'Raison inconnue' using errcode = 'P0001', detail = 'controles_invalides';
  end if;
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array' or jsonb_array_length(p_lignes) > 1000 then
    raise exception 'Lignes invalides' using errcode = 'P0001', detail = 'controles_invalides';
  end if;
  perform set_config('app.controles_par_fonction', 'oui', true);
  for v in select * from jsonb_array_elements(p_lignes) loop
    if jsonb_typeof(v) <> 'object' or jsonb_typeof(v -> 'facture_id') is distinct from 'string' or jsonb_typeof(v -> 'cle') is distinct from 'string'
       or jsonb_typeof(v -> 'etat') is distinct from 'string' or jsonb_typeof(v -> 'pastille') is distinct from 'object'
       or jsonb_typeof(v -> 'nb_anomalies') is distinct from 'number' or jsonb_typeof(v -> 'nb_a_verifier') is distinct from 'number'
       or jsonb_typeof(v -> 'version_regle') is distinct from 'number' then
      raise exception 'Ligne invalide' using errcode = 'P0001', detail = 'controles_invalides';
    end if;
    begin
      v_facture := (v ->> 'facture_id')::uuid;
      v_nb_a := (v ->> 'nb_anomalies')::integer;
      v_nb_v := (v ->> 'nb_a_verifier')::integer;
      v_version := (v ->> 'version_regle')::integer;
    exception when others then
      raise exception 'Ligne invalide' using errcode = 'P0001', detail = 'controles_invalides';
    end;
    v_cle := v ->> 'cle'; v_etat := v ->> 'etat'; v_pastille := v -> 'pastille';
    if not (v_etat = any (public.liste_controles_etats())) then
      raise exception 'État inconnu' using errcode = 'P0001', detail = 'controles_invalides';
    end if;
    select c.* into v_r from public.factures_controles c where c.facture_id = v_facture and c.archive_le is null for update;
    v_trouve := found;
    if not v_trouve then
      insert into public.factures_controles (facture_id, cle, etat, nb_anomalies, nb_a_verifier, pastille, version_regle, raison)
      values (v_facture, v_cle, v_etat, v_nb_a, v_nb_v, v_pastille, v_version, p_raison) returning id into v_id;
      perform public.journaliser_modification('factures_controles', v_id, 'creation', public.utilisateur_obligatoire(), null, null,
        jsonb_build_object('facture_id', v_facture, 'etat', v_etat, 'nb_anomalies', v_nb_a, 'nb_a_verifier', v_nb_v, 'pastille', v_pastille, 'cle', v_cle));
      v_creees := v_creees + 1;
    elsif v_r.pastille is distinct from v_pastille or v_r.etat is distinct from v_etat or v_r.nb_anomalies is distinct from v_nb_a
          or v_r.nb_a_verifier is distinct from v_nb_v or v_r.cle is distinct from v_cle then
      update public.factures_controles set cle = v_cle, etat = v_etat, nb_anomalies = v_nb_a, nb_a_verifier = v_nb_v, pastille = v_pastille, version_regle = v_version,
             raison = p_raison, calcule_le = now(), pastille_changee_le = now()
       where id = v_r.id;
      perform public.journaliser_modification('factures_controles', v_r.id, 'modification', public.utilisateur_obligatoire(), null,
        jsonb_build_object('etat', v_r.etat, 'nb_anomalies', v_r.nb_anomalies, 'nb_a_verifier', v_r.nb_a_verifier, 'pastille', v_r.pastille, 'cle', v_r.cle),
        jsonb_build_object('etat', v_etat, 'nb_anomalies', v_nb_a, 'nb_a_verifier', v_nb_v, 'pastille', v_pastille, 'cle', v_cle));
      v_changees := v_changees + 1;
    else
      update public.factures_controles set calcule_le = now(), version_regle = v_version, raison = p_raison where id = v_r.id;
      v_inchangees := v_inchangees + 1;
    end if;
  end loop;
  perform set_config('app.controles_par_fonction', '', true);
  return jsonb_build_object('ok', true, 'creees', v_creees, 'changees', v_changees, 'inchangees', v_inchangees);
end $$;

-- factures_controles_file_prendre : les demandes en attente, les plus anciennes d'abord (p_limite, 1 à 10000), VERROUILLÉES pour la transaction (« for update skip locked » : deux
-- recalculs en même temps ne prennent jamais la même demande). Rend { demandes: [{ id, numero, portee, cle, facture_id }], groupes: [{ portee, cle, facture_id }] (sans doublon),
-- numero_max }. À clore dans la MÊME transaction, après l'écriture du statut (factures_controles_file_clore) ; une demande arrivée pendant le calcul n'est pas prise : elle reste.
create or replace function public.factures_controles_file_prendre(p_limite integer) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v jsonb;
begin
  if not public.factures_controles_voie_permise() then
    raise exception 'File des contrôles : réservée au serveur (écran ou routine)' using errcode = 'P0001', detail = 'controles_voie_refusee';
  end if;
  if p_limite is null or p_limite < 1 or p_limite > 10000 then
    raise exception 'Limite invalide' using errcode = 'P0001', detail = 'controles_invalides';
  end if;
  with prises as (
    select d.id, d.numero, d.portee, d.cle, d.facture_id from public.factures_controles_a_refaire d
     where d.archive_le is null order by d.numero limit p_limite for update skip locked
  )
  select jsonb_build_object(
           'demandes', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'numero', p.numero, 'portee', p.portee, 'cle', p.cle, 'facture_id', p.facture_id) order by p.numero) from prises p), '[]'::jsonb),
           'groupes', coalesce((select jsonb_agg(g order by g::text) from (select distinct jsonb_build_object('portee', p.portee, 'cle', p.cle, 'facture_id', p.facture_id) as g from prises p) x), '[]'::jsonb),
           'numero_max', (select max(p.numero) from prises p))
    into v;
  return v;
end $$;

-- factures_controles_file_clore : tamponne (archive) les demandes données, encore en attente. Rend le nombre clos.
create or replace function public.factures_controles_file_clore(p_ids uuid[]) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_n integer;
begin
  if not public.factures_controles_voie_permise() then
    raise exception 'File des contrôles : réservée au serveur (écran ou routine)' using errcode = 'P0001', detail = 'controles_voie_refusee';
  end if;
  if p_ids is null or cardinality(p_ids) > 10000 then
    raise exception 'Demandes invalides' using errcode = 'P0001', detail = 'controles_invalides';
  end if;
  perform set_config('app.controles_par_fonction', 'oui', true);
  update public.factures_controles_a_refaire set archive_le = now() where id = any (p_ids) and archive_le is null;
  get diagnostics v_n = row_count;
  perform set_config('app.controles_par_fonction', '', true);
  return v_n;
end $$;

-- factures_controles_retirer : RETIRE (archive) le statut en vigueur des factures données (une facture décidée n'a plus de statut : le statut ne concerne que les factures à
-- valider). p_factures = identifiants de factures (1000 au plus). Journal « archiver » pour chaque ligne retirée. Rend le nombre retiré.
create or replace function public.factures_controles_retirer(p_factures uuid[]) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_r record; v_n integer := 0;
begin
  if not public.factures_controles_voie_permise() then
    raise exception 'Statut des contrôles : écriture réservée au serveur (écran ou routine)' using errcode = 'P0001', detail = 'controles_voie_refusee';
  end if;
  if p_factures is null or cardinality(p_factures) > 1000 then
    raise exception 'Factures invalides' using errcode = 'P0001', detail = 'controles_invalides';
  end if;
  perform set_config('app.controles_par_fonction', 'oui', true);
  for v_r in update public.factures_controles set archive_le = now(), archive_par = public.utilisateur_obligatoire()
              where facture_id = any (p_factures) and archive_le is null returning id, facture_id, etat loop
    perform public.journaliser_modification('factures_controles', v_r.id, 'archiver', public.utilisateur_obligatoire(), null,
      jsonb_build_object('facture_id', v_r.facture_id, 'etat', v_r.etat), null);
    v_n := v_n + 1;
  end loop;
  perform set_config('app.controles_par_fonction', '', true);
  return v_n;
end $$;

-- factures_controles_demander : une demande posée par le serveur (« toutes », ou un fournisseur), raison de la liste fermée. Rend l'identifiant de la demande.
create or replace function public.factures_controles_demander(p_portee text, p_cle text, p_raison text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if not public.factures_controles_voie_permise() then
    raise exception 'File des contrôles : réservée au serveur (écran ou routine)' using errcode = 'P0001', detail = 'controles_voie_refusee';
  end if;
  if p_portee is null or p_portee not in ('toutes', 'fournisseur') or p_raison is null or not (p_raison = any (public.liste_controles_demandes())) then
    raise exception 'Demande invalide' using errcode = 'P0001', detail = 'controles_invalides';
  end if;
  perform set_config('app.controles_par_fonction', 'oui', true);
  insert into public.factures_controles_a_refaire (portee, cle, raison) values (p_portee, case when p_portee = 'toutes' then null else p_cle end, p_raison) returning id into v_id;
  perform set_config('app.controles_par_fonction', '', true);
  return v_id;
end $$;

-- factures_controles_noter_empreinte : compare l'empreinte de l'identité de l'espace et la version des règles à celles du dernier calcul ; si l'une diffère (ou s'il n'y en avait pas),
-- les range et pose UNE demande « toutes ». Rend { changee, identite_changee, version_changee }.
create or replace function public.factures_controles_noter_empreinte(p_empreinte text, p_version_regle integer) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_r public.factures_controles_reglage%rowtype; v_trouve boolean; v_espace text; v_identite boolean; v_version boolean;
begin
  if not public.factures_controles_voie_permise() then
    raise exception 'Réglage des contrôles : réservé au serveur (écran ou routine)' using errcode = 'P0001', detail = 'controles_voie_refusee';
  end if;
  if p_empreinte is null or p_empreinte !~ '^[0-9a-f]{64}$' or p_version_regle is null or p_version_regle < 1 or p_version_regle > 1000000 then
    raise exception 'Empreinte invalide' using errcode = 'P0001', detail = 'controles_invalides';
  end if;
  v_espace := public.espace_obligatoire();
  perform pg_advisory_xact_lock(hashtextextended('factures_controles_reglage:' || v_espace, 0));
  select r.* into v_r from public.factures_controles_reglage r where r.espace_id = v_espace and r.archive_le is null order by r.cree_le limit 1 for update;
  v_trouve := found;
  v_identite := not v_trouve or v_r.identite_empreinte is distinct from p_empreinte;
  v_version := not v_trouve or v_r.version_regle_vue is distinct from p_version_regle;
  if not (v_identite or v_version) then
    return jsonb_build_object('changee', false, 'identite_changee', false, 'version_changee', false);
  end if;
  perform set_config('app.controles_par_fonction', 'oui', true);
  if v_trouve then
    update public.factures_controles_reglage set identite_empreinte = p_empreinte, version_regle_vue = p_version_regle where id = v_r.id;
  else
    insert into public.factures_controles_reglage (identite_empreinte, version_regle_vue) values (p_empreinte, p_version_regle);
  end if;
  insert into public.factures_controles_a_refaire (portee, raison) values ('toutes', case when v_identite then 'identite_espace' else 'version_regle' end);
  perform set_config('app.controles_par_fonction', '', true);
  return jsonb_build_object('changee', true, 'identite_changee', v_identite, 'version_changee', v_version);
end $$;

-- regler_controles_factures_source : l'INTERRUPTEUR (modèle exact de regler_lecture_factures_moteur, 058). Écran seulement ; l'identité (titulaire seul) est contrôlée par le
-- serveur, avant la base. Rien de changé : rien d'écrit. Rend la valeur en vigueur.
create or replace function public.regler_controles_factures_source(p_source text, p_qui text, p_qui_id uuid default null)
returns text language plpgsql
set search_path = public, pg_temp as $$
declare v_r public.factures_controles_reglage%rowtype; v_trouve boolean; v_id uuid; v_espace text;
begin
  if not coalesce(public.est_personne_valide(btrim(coalesce(p_qui, ''))), false) then
    raise exception 'Contrôles des factures : l''identité de la personne (une adresse e-mail) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if coalesce(current_setting('app.par_ou', true), '') <> 'ecran' then
    raise exception 'Les contrôles des factures se règlent seulement depuis l''écran' using errcode = 'P0001', detail = 'reglage_par_ecran';
  end if;
  if p_source is null or not (p_source = any (public.liste_controles_sources())) then
    raise exception 'Source inconnue : ecran ou statut' using errcode = 'P0001', detail = 'source_inconnue';
  end if;
  v_espace := public.espace_obligatoire();
  perform pg_advisory_xact_lock(hashtextextended('factures_controles_reglage:' || v_espace, 0));
  select r.* into v_r from public.factures_controles_reglage r where r.espace_id = v_espace and r.archive_le is null order by r.cree_le limit 1 for update;
  v_trouve := found;
  if (v_trouve and v_r.controles_factures_source = p_source) or (not v_trouve and p_source = 'ecran') then
    return p_source;   -- rien de changé : rien d'écrit
  end if;
  perform set_config('app.controles_par_fonction', 'oui', true);
  if v_trouve then
    update public.factures_controles_reglage set controles_factures_source = p_source where id = v_r.id;
    v_id := v_r.id;
  else
    insert into public.factures_controles_reglage (controles_factures_source) values (p_source) returning id into v_id;
  end if;
  perform set_config('app.controles_par_fonction', '', true);
  return p_source;
end $$;

-- ------------------------------------------------------------------ 8. Registre, listes fermées, « par où », identifiant figé, mode d'emploi
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('factures_controles', 'source', null, null, false,
   'Le résultat des contrôles automatiques de chaque facture à traiter (rouge, orange, rien, ou non faits), calculé par le serveur avec les règles de l''écran et rangé tel quel ; journal avant / après à chaque changement de pastille.',
   'Une seule ligne en vigueur par facture (index unique) ; écrite seulement par factures_controles_ecrire.'),
  ('factures_controles_a_refaire', 'source', null, null, false,
   'La file des demandes « à re-contrôler » : une ligne ajoutée par la base à chaque écriture qui peut changer une pastille, dans la même transaction ; tamponnée quand le serveur l''a traitée.',
   'Ajout seul : une demande ne se modifie pas ; seule sa clôture (archive) est posée par le serveur.'),
  ('factures_controles_reglage', 'source', null, null, false,
   'Une ligne par espace : l''interrupteur des contrôles des factures (ecran par défaut, statut), l''empreinte de l''identité de l''espace et la version des règles du dernier calcul.',
   'Une seule ligne par espace (index unique sur l''espace) ; modifiée seulement par ses fonctions.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier, archive_le = null;

select public.poser_contrainte_liste('factures_controles', 'factures_controles_etat_liste', 'etat = any (public.liste_controles_etats())');
select public.poser_contrainte_liste('factures_controles', 'factures_controles_raison_liste', 'raison = any (public.liste_controles_raisons())');
select public.poser_contrainte_liste('factures_controles_a_refaire', 'factures_controles_a_refaire_portee_liste', 'portee = any (public.liste_controles_portees())');
select public.poser_contrainte_liste('factures_controles_a_refaire', 'factures_controles_a_refaire_raison_liste', 'raison = any (public.liste_controles_demandes())');
select public.poser_contrainte_liste('factures_controles_reglage', 'factures_controles_reglage_source_liste', 'controles_factures_source = any (public.liste_controles_sources())');
select public.poser_listes_socle('factures_controles');
select public.poser_listes_socle('factures_controles_a_refaire');
select public.poser_listes_socle('factures_controles_reglage');
select public.poser_liste_tables_journal();
select public.poser_par_ou('factures_controles');
select public.poser_par_ou('factures_controles_a_refaire');
select public.poser_par_ou('factures_controles_reglage');
select public.poser_id_fige('factures_controles');
select public.poser_id_fige('factures_controles_a_refaire');
select public.poser_id_fige('factures_controles_reglage');

select public.remplir_mode_emploi();
update public.mode_emploi_objets set archive_le = null where objet in ('factures_controles', 'factures_controles_a_refaire', 'factures_controles_reglage') and archive_le is not null;
update public.mode_emploi_champs set archive_le = null where objet in ('factures_controles', 'factures_controles_a_refaire', 'factures_controles_reglage') and archive_le is not null;
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Le statut des contrôles est calculé par le serveur : on ne le crée pas à la main.'
 where objet = 'factures_controles';
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Les demandes de re-contrôle naissent toutes seules, à chaque écriture d''une facture.'
 where objet = 'factures_controles_a_refaire';
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Le réglage des contrôles se fait depuis l''écran, par le titulaire.'
 where objet = 'factures_controles_reglage';
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'Le statut des contrôles est calculé par le serveur : on ne le modifie pas à la main.'
 where objet = 'factures_controles' and champ not in ('id', 'espace_id', 'cree_le', 'cree_par', 'modifie_le', 'modifie_par', 'par_ou');
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'Une demande de re-contrôle ne se modifie pas : le serveur la clôt quand il l''a traitée.'
 where objet = 'factures_controles_a_refaire' and champ not in ('id', 'espace_id', 'cree_le', 'cree_par', 'modifie_le', 'modifie_par', 'par_ou');
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'Le réglage des contrôles se modifie seulement par ses fonctions (interrupteur : depuis l''écran, par le titulaire).'
 where objet = 'factures_controles_reglage' and champ not in ('id', 'espace_id', 'cree_le', 'cree_par', 'modifie_le', 'modifie_par', 'par_ou');
select public.structure_fin();

-- ------------------------------------------------------------------ 9. DROITS
-- Tout est retiré à tout le monde, puis :
--   porte : lit le statut, la file et le réglage ; écrit SEULEMENT par les fonctions (les gardes refusent toute écriture directe) ;
--   robot_reflets (n8n) et robot_lecture : SEULEMENT « ajouter » dans la file (le déclencheur s'exécute avec leurs droits ; la garde refuse un ajout à la main) ;
--   indicateurs et robot_courrier (il n'écrit aucune table source) : rien.
revoke all on public.factures_controles, public.factures_controles_a_refaire, public.factures_controles_reglage, public.factures_controles_etat, public.v_factures_controles_source
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.factures_controles to porte;
grant update (cle, etat, nb_anomalies, nb_a_verifier, pastille, version_regle, calcule_le, pastille_changee_le, raison, archive_le, archive_par, modifie_le, modifie_par, par_ou)
  on public.factures_controles to porte;   -- archive_le, archive_par : retirer le statut d'une facture décidée (factures_controles_retirer seulement : la garde)
grant select, insert on public.factures_controles_a_refaire to porte;
grant update (archive_le, archive_par, modifie_le, modifie_par, par_ou) on public.factures_controles_a_refaire to porte;
grant insert on public.factures_controles_a_refaire to robot_reflets, robot_lecture;   -- robot_courrier n'écrit aucune table source (054 à 067) : rien pour lui
grant select, insert on public.factures_controles_reglage to porte;
grant update (controles_factures_source, identite_empreinte, version_regle_vue, modifie_le, modifie_par, par_ou) on public.factures_controles_reglage to porte;
grant select on public.factures_controles_etat, public.v_factures_controles_source to porte;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in ('liste_controles_etats', 'liste_controles_raisons', 'liste_controles_portees', 'liste_controles_demandes',
              'liste_controles_sources', 'factures_controles_garde', 'factures_controles_a_refaire_garde', 'factures_controles_reglage_garde', 'factures_controles_apres_ajout',
              'factures_controles_apres_modification', 'factures_controles_apres_fournisseur', 'factures_controles_apres_etablissement', 'factures_controles_voie_permise',
              'factures_controles_ecrire', 'factures_controles_retirer', 'factures_controles_file_prendre', 'factures_controles_file_clore', 'factures_controles_demander', 'factures_controles_noter_empreinte', 'regler_controles_factures_source') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f.sig);
    if f.proname like 'liste_controles_%' then
      -- appelées par les contraintes à chaque ajout : tout rôle qui ajoute doit pouvoir les exécuter (et robot_reflets, comme toutes les listes : test 11)
      execute format('grant execute on function %s to porte, robot_reflets, robot_lecture', f.sig);
    elsif f.proname in ('factures_controles_voie_permise', 'factures_controles_ecrire', 'factures_controles_retirer', 'factures_controles_file_prendre', 'factures_controles_file_clore',
                        'factures_controles_demander', 'factures_controles_noter_empreinte', 'regler_controles_factures_source') then
      execute format('grant execute on function %s to porte', f.sig);
    end if;
    -- les fonctions de déclencheur et les gardes n'ont besoin d'aucun droit d'exécution (vérifié à la création du déclencheur)
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
