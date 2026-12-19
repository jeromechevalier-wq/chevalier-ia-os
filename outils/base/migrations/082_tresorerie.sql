-- 082 : la BASE du module Trésorerie (PR 1 : tables, fonctions d'écriture, droits, historique, vues de la prévision ; AUCUN écran, aucune porte serveur).
-- PAS ENCORE INSTALLÉE. Installation : avec l'accord du propriétaire, base d'essai d'abord, une sauvegarde avant et une répétition à blanc ; l'espace
-- concerné prévenu. Le module n'est destiné qu'à UN espace, mais ses tables existent (vides) dans toutes les bases (génériques : préfixe tresorerie_).
-- Prérequis : 004 (factures_identite), 050 (espace_modele, espaces_connus, preparer_espaces), 054 (rôle robot_courrier), la vue public.factures (075) et
-- public.fournisseurs. Ne dépend ni de 077, ni de 079, ni de 080, ni de 081 (Prévisionnel).
--
-- Ce que fait ce fichier :
--   1. Sept tables, toutes du socle (espace_id, qui et quand, jamais de suppression) SANS journal automatique (décision 1 : journal_modifications est lisible par
--      n8n, y laisser des salaires serait les exposer) : l'historique propre au module (tresorerie_historique, ajout seul) le remplace.
--        tresorerie_acces       la liste des personnes qui voient la trésorerie (écrite par le propriétaire de la base seul ; liste vide = personne ne voit rien) ;
--        tresorerie_societes    les sociétés (texte, lien facultatif vers un fournisseur des Achats) ;
--        tresorerie_lignes      une pièce (facture, avoir) saisie, ou une facture d'Achats (qui ne porte alors ni numéro, ni date, ni montant : ils se lisent dans Achats) ;
--        tresorerie_echeances   ce qui se paie ou s'encaisse : une ou plusieurs par ligne ; la date lue sur la facture n'est jamais écrasée, la saisie de la personne s'écrit à côté ;
--        tresorerie_soldes      le solde saisi (ajout seul) ;
--        tresorerie_repetitions les dépenses qui reviennent (la création des lignes à l'avance est la PR 5) ;
--        tresorerie_historique  qui, quand, par où, avant / après (ajout seul).
--   2. L'accès : une règle de sécurité par ligne « restrictive » sur les six tables de données, dont toute la condition vit dans la fonction
--      tresorerie_acces_ouvert() : rôle porte, voie « écran », personne présente dans tresorerie_acces. L'assistant, n8n, les robots et le propriétaire de la base
--      ne voient AUCUNE ligne, même si un droit SQL leur est rendu par erreur (le rejeu de 007 en redonne).
--   3. Les fonctions d'écriture (sans security definer, droits de porte), seule façon d'écrire dans ces tables (déclencheur de garde) ; chacune écrit sa ligne d'historique
--      dans la même transaction et rend { ok, id, avertissements } ; elle AVERTIT, elle ne bloque pas (total qui ne tombe pas juste, doublon probable, date passée...).
--   4. Les vues de la prévision (security_invoker) : tresorerie_v_echeances, tresorerie_v_prevision, tresorerie_v_semaines.
--
-- Refus : errcode P0001 et un code dans « detail » : acces_refuse, societe_introuvable, ligne_introuvable, echeance_introuvable, facture_introuvable, fournisseur_introuvable,
-- echeance_remplacee, ligne_retiree, champ_achats, champ_inconnu, raison_obligatoire, defaire_impossible, montant_invalide, nom_obligatoire, sens_invalide, famille_invalide,
-- moyen_invalide, date_obligatoire, parts_invalides, delegation_active, pas_en_delegation, repetition_introuvable, periodicite_invalide, jour_invalide, societe_existe,
-- date_lue_figee, plusieurs_parts ; tresorerie_par_fonction (écriture hors des fonctions) ; tresorerie_acces_proprietaire (la liste des personnes ne s'écrit pas par la porte).
--
-- REJEU : rejouable (create or replace, if not exists, drop ... if exists avant add constraint). APRÈS un rejeu de 007 (qui redonne des droits à tous les rôles),
-- REJOUER 082 : l'étape « Droits » retire de nouveau ces droits (la règle de sécurité par ligne protège de toute façon). Tout rejeu complet va jusqu'à la DERNIÈRE migration.
-- Prouvée par le test 82_tresorerie.sql (et 01, 02, 14, 51, 55, 56 pour les exceptions nommées).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.espace_modele()') is null or to_regprocedure('public.espaces_connus()') is null or to_regprocedure('public.preparer_espaces()') is null then
    raise exception '082 demande la migration 050';
  end if;
  if to_regclass('public.factures_identite') is null or to_regclass('public.factures') is null or to_regclass('public.fournisseurs') is null then
    raise exception '082 demande les Achats (factures_identite, factures, fournisseurs)';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'robot_courrier') then
    raise exception '082 demande la migration 054 (rôle robot_courrier)';
  end if;
end $$;

-- ------------------------------------------------------------------ 0. Les deux fonctions de base (pas de table nécessaire)
-- Aujourd'hui à Paris : la SEULE source de « aujourd'hui » du module (vues, fonctions et tests).
create or replace function public.tresorerie_aujourdhui() returns date
language sql stable
set search_path = public, pg_temp as $$ select (now() at time zone 'Europe/Paris')::date $$;

-- ------------------------------------------------------------------ 1. Les tables
create table if not exists public.tresorerie_acces (
  id uuid primary key default gen_random_uuid(),
  utilisateur text not null,
  actif boolean not null default true
);
select public.poser_socle('tresorerie_acces');   -- journal conservé : aucun montant dans cette table
create unique index if not exists tresorerie_acces_unique on public.tresorerie_acces (espace_id, lower(utilisateur));

-- La fonction de contrôle d'accès, qui lit tresorerie_acces (créée ci-dessus). Elle teste DANS CET ORDRE, avec un « return false » à chaque étape : écrite en SQL pur
-- avec des « and », PostgreSQL pourrait lire la table avant de tester le rôle.
create or replace function public.tresorerie_acces_ouvert() returns boolean
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_espace text; v_qui text;
begin
  if current_user::text <> 'porte' then return false; end if;
  if coalesce(current_setting('app.par_ou', true), '') <> 'ecran' then return false; end if;
  v_espace := public.espace_courant();
  v_qui := public.utilisateur_courant();
  if coalesce(v_espace, '') = '' or coalesce(btrim(v_qui), '') = '' then return false; end if;
  return exists (select 1 from public.tresorerie_acces a
                  where a.espace_id = v_espace and lower(a.utilisateur) = lower(v_qui) and a.actif and a.archive_le is null);
end $$;

create table if not exists public.tresorerie_societes (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  sens text not null,
  famille text not null default 'normal',
  salaires boolean not null default false,
  fournisseur_id uuid
);
select public.poser_socle('tresorerie_societes', true, false);
alter table public.tresorerie_societes drop constraint if exists tresorerie_societes_nom_valide;
alter table public.tresorerie_societes add constraint tresorerie_societes_nom_valide check (char_length(btrim(nom)) between 1 and 200 and nom = btrim(nom));
alter table public.tresorerie_societes drop constraint if exists tresorerie_societes_fournisseur_fk;
alter table public.tresorerie_societes add constraint tresorerie_societes_fournisseur_fk
  foreign key (espace_id, fournisseur_id) references public.fournisseurs (espace_id, id);
create unique index if not exists tresorerie_societes_nom_unique on public.tresorerie_societes (espace_id, lower(btrim(nom))) where archive_le is null;
create unique index if not exists tresorerie_societes_fournisseur_unique on public.tresorerie_societes (espace_id, fournisseur_id) where fournisseur_id is not null and archive_le is null;

create table if not exists public.tresorerie_repetitions (
  id uuid primary key default gen_random_uuid(),
  societe_id uuid not null,
  periodicite text not null,
  jour integer not null,
  montant numeric(12,2) not null,
  moyen text,
  avoir boolean not null default false,
  prochaine_le date,
  arretee_le timestamptz
);
select public.poser_socle('tresorerie_repetitions', true, false);
comment on table public.tresorerie_repetitions is 'Les dépenses qui reviennent. Un jour 29 à 31 vaut « dernier jour du mois ». La création automatique des lignes à l''avance est la PR 5.';
alter table public.tresorerie_repetitions drop constraint if exists tresorerie_repetitions_societe_fk;
alter table public.tresorerie_repetitions add constraint tresorerie_repetitions_societe_fk
  foreign key (espace_id, societe_id) references public.tresorerie_societes (espace_id, id);
alter table public.tresorerie_repetitions drop constraint if exists tresorerie_repetitions_jour_valide;
alter table public.tresorerie_repetitions add constraint tresorerie_repetitions_jour_valide check (jour between 1 and 31);
alter table public.tresorerie_repetitions drop constraint if exists tresorerie_repetitions_montant_valide;
alter table public.tresorerie_repetitions add constraint tresorerie_repetitions_montant_valide check (montant > 0);

create table if not exists public.tresorerie_lignes (
  id uuid primary key default gen_random_uuid(),
  societe_id uuid,
  facture_id uuid,
  numero text,
  date_piece date,
  montant_ttc numeric(12,2),
  avoir boolean not null default false,
  urgent boolean not null default false,
  a_confirmer boolean not null default false,
  origine text not null default 'saisie',
  repetition_id uuid,
  commentaire_retrait text
);
select public.poser_socle('tresorerie_lignes', true, false);
alter table public.tresorerie_lignes drop constraint if exists tresorerie_lignes_societe_fk;
alter table public.tresorerie_lignes add constraint tresorerie_lignes_societe_fk
  foreign key (espace_id, societe_id) references public.tresorerie_societes (espace_id, id);
alter table public.tresorerie_lignes drop constraint if exists tresorerie_lignes_facture_fk;
alter table public.tresorerie_lignes add constraint tresorerie_lignes_facture_fk
  foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
alter table public.tresorerie_lignes drop constraint if exists tresorerie_lignes_repetition_fk;
alter table public.tresorerie_lignes add constraint tresorerie_lignes_repetition_fk
  foreign key (espace_id, repetition_id) references public.tresorerie_repetitions (espace_id, id);
alter table public.tresorerie_lignes drop constraint if exists tresorerie_lignes_societe_ou_facture;
-- REPRISE R7 (T1) : la règle « une société OU une facture » est reposée seulement sur une base qui n'a pas encore passé T1. T1 (122) la retire et ajoute
-- tresorerie_lignes.personne_id : sa présence (une condition de STRUCTURE, jamais de données) dit « T1 est passée », et le rejeu ne la remet plus.
do $r7$ begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.tresorerie_lignes'::regclass and attname = 'personne_id' and not attisdropped) then
    alter table public.tresorerie_lignes add constraint tresorerie_lignes_societe_ou_facture check (societe_id is not null or facture_id is not null);
  end if;
end $r7$;
-- Décision 5 : une ligne venue d'Achats ne porte ni numéro, ni date, ni montant (ils se lisent dans public.factures, rien n'est recopié).
alter table public.tresorerie_lignes drop constraint if exists tresorerie_lignes_achats_sans_copie;
alter table public.tresorerie_lignes add constraint tresorerie_lignes_achats_sans_copie
  check (facture_id is null or (numero is null and date_piece is null and montant_ttc is null));
-- Une ligne saisie a toujours son montant ; seule une ligne d'Achats dont la lecture a raté peut n'en avoir aucun (la vue la garde, sans l'additionner).
alter table public.tresorerie_lignes drop constraint if exists tresorerie_lignes_montant_obligatoire;
alter table public.tresorerie_lignes add constraint tresorerie_lignes_montant_obligatoire check (facture_id is not null or montant_ttc is not null);
alter table public.tresorerie_lignes drop constraint if exists tresorerie_lignes_montant_positif;
alter table public.tresorerie_lignes add constraint tresorerie_lignes_montant_positif check (montant_ttc is null or montant_ttc >= 0);
alter table public.tresorerie_lignes drop constraint if exists tresorerie_lignes_retrait_raison;
alter table public.tresorerie_lignes add constraint tresorerie_lignes_retrait_raison check (archive_le is null or char_length(btrim(coalesce(commentaire_retrait, ''))) > 0);
create unique index if not exists tresorerie_lignes_facture_unique on public.tresorerie_lignes (espace_id, facture_id) where facture_id is not null;
create index if not exists tresorerie_lignes_societe_idx on public.tresorerie_lignes (espace_id, societe_id);

create table if not exists public.tresorerie_echeances (
  id uuid primary key default gen_random_uuid(),
  ligne_id uuid not null,
  rang integer not null default 1,
  montant numeric(12,2),
  date_lue date,
  date_saisie date,
  moyen text,
  regle_le date,
  coche_le timestamptz,
  coche_par text,
  delegation boolean not null default false,
  delegation_payee_le date,
  remplacee_le timestamptz
);
select public.poser_socle('tresorerie_echeances', true, false);
alter table public.tresorerie_echeances drop constraint if exists tresorerie_echeances_ligne_fk;
alter table public.tresorerie_echeances add constraint tresorerie_echeances_ligne_fk
  foreign key (espace_id, ligne_id) references public.tresorerie_lignes (espace_id, id);
alter table public.tresorerie_echeances drop constraint if exists tresorerie_echeances_rang_valide;
alter table public.tresorerie_echeances add constraint tresorerie_echeances_rang_valide check (rang >= 1);
alter table public.tresorerie_echeances drop constraint if exists tresorerie_echeances_montant_valide;
alter table public.tresorerie_echeances add constraint tresorerie_echeances_montant_valide check (montant is null or montant > 0);
alter table public.tresorerie_echeances drop constraint if exists tresorerie_echeances_coche_coherent;
alter table public.tresorerie_echeances add constraint tresorerie_echeances_coche_coherent
  check ((regle_le is null) = (coche_le is null) and (coche_le is null) = (coche_par is null));
alter table public.tresorerie_echeances drop constraint if exists tresorerie_echeances_delegation_coherente;
alter table public.tresorerie_echeances add constraint tresorerie_echeances_delegation_coherente
  check ((delegation_payee_le is null or delegation) and not (delegation and regle_le is not null));
create unique index if not exists tresorerie_echeances_rang_unique on public.tresorerie_echeances (espace_id, ligne_id, rang) where remplacee_le is null;
create index if not exists tresorerie_echeances_ligne_idx on public.tresorerie_echeances (espace_id, ligne_id);

create table if not exists public.tresorerie_soldes (
  id uuid primary key default gen_random_uuid(),
  montant numeric(12,2) not null,
  date_solde date not null,
  saisi_le timestamptz not null,
  ordre bigint generated always as identity
);
select public.poser_socle('tresorerie_soldes', true, false);
drop trigger if exists tresorerie_soldes_ajout_seul on public.tresorerie_soldes;
create trigger tresorerie_soldes_ajout_seul before update on public.tresorerie_soldes for each row execute function public.ajout_seul();

create table if not exists public.tresorerie_historique (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  ligne_id uuid,
  echeance_id uuid,
  societe_id uuid,
  solde_id uuid,
  repetition_id uuid,
  action text not null,
  qui text not null,
  quand timestamptz not null,
  avant jsonb,
  apres jsonb,
  annule_id uuid
);
select public.poser_socle('tresorerie_historique', true, false);
alter table public.tresorerie_historique drop constraint if exists tresorerie_historique_ligne_fk;
alter table public.tresorerie_historique add constraint tresorerie_historique_ligne_fk foreign key (espace_id, ligne_id) references public.tresorerie_lignes (espace_id, id);
alter table public.tresorerie_historique drop constraint if exists tresorerie_historique_echeance_fk;
alter table public.tresorerie_historique add constraint tresorerie_historique_echeance_fk foreign key (espace_id, echeance_id) references public.tresorerie_echeances (espace_id, id);
alter table public.tresorerie_historique drop constraint if exists tresorerie_historique_societe_fk;
alter table public.tresorerie_historique add constraint tresorerie_historique_societe_fk foreign key (espace_id, societe_id) references public.tresorerie_societes (espace_id, id);
alter table public.tresorerie_historique drop constraint if exists tresorerie_historique_solde_fk;
alter table public.tresorerie_historique add constraint tresorerie_historique_solde_fk foreign key (espace_id, solde_id) references public.tresorerie_soldes (espace_id, id);
alter table public.tresorerie_historique drop constraint if exists tresorerie_historique_repetition_fk;
alter table public.tresorerie_historique add constraint tresorerie_historique_repetition_fk foreign key (espace_id, repetition_id) references public.tresorerie_repetitions (espace_id, id);
alter table public.tresorerie_historique drop constraint if exists tresorerie_historique_annule_fk;
alter table public.tresorerie_historique add constraint tresorerie_historique_annule_fk foreign key (espace_id, annule_id) references public.tresorerie_historique (espace_id, id);
create index if not exists tresorerie_historique_ligne_idx on public.tresorerie_historique (espace_id, ligne_id, ordre);
create index if not exists tresorerie_historique_echeance_idx on public.tresorerie_historique (espace_id, echeance_id, ordre);
drop trigger if exists tresorerie_historique_ajout_seul on public.tresorerie_historique;
create trigger tresorerie_historique_ajout_seul before update on public.tresorerie_historique for each row execute function public.ajout_seul();

-- Les listes fermées (règle 4 et surveillant) : sens, famille, origine, moyen, périodicité, action de l'historique, personnes.
select public.poser_listes_socle(t) from unnest(array['tresorerie_acces', 'tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances',
                                                      'tresorerie_soldes', 'tresorerie_historique']) t;
select public.poser_contrainte_liste('tresorerie_acces', 'tresorerie_acces_utilisateur_liste', 'public.est_personne_valide(utilisateur)');
select public.poser_contrainte_liste('tresorerie_societes', 'tresorerie_societes_sens_liste', 'sens = any (array[''client'', ''fournisseur''])');
select public.poser_contrainte_liste('tresorerie_societes', 'tresorerie_societes_famille_liste', 'famille = any (array[''normal'', ''cotisations'', ''tva''])');
select public.poser_contrainte_liste('tresorerie_lignes', 'tresorerie_lignes_origine_liste', 'origine = any (array[''saisie'', ''achats'', ''repetition'', ''reprise''])');
select public.poser_contrainte_liste('tresorerie_echeances', 'tresorerie_echeances_moyen_liste',
  'moyen is null or moyen = any (array[''virement'', ''prelevement'', ''cb'', ''cheque'', ''traite''])');
select public.poser_contrainte_liste('tresorerie_echeances', 'tresorerie_echeances_coche_par_liste', 'coche_par is null or public.est_personne_valide(coche_par)');
select public.poser_contrainte_liste('tresorerie_repetitions', 'tresorerie_repetitions_periodicite_liste', 'periodicite = any (array[''mois'', ''trimestre'', ''annee''])');
select public.poser_contrainte_liste('tresorerie_repetitions', 'tresorerie_repetitions_moyen_liste',
  'moyen is null or moyen = any (array[''virement'', ''prelevement'', ''cb'', ''cheque'', ''traite''])');
select public.poser_contrainte_liste('tresorerie_historique', 'tresorerie_historique_action_liste',
  'action = any (array[''creer_societe'', ''modifier_societe'', ''creer_ligne'', ''corriger'', ''retirer'', ''remettre'', ''regler'', ''remettre_a_payer'', ''changer_date'', ''decouper'', '
  '''redecouper'', ''urgent'', ''delegation'', ''delegation_payee'', ''solde'', ''repetition'', ''arreter_repetition'', ''defaire''])');
select public.poser_contrainte_liste('tresorerie_historique', 'tresorerie_historique_qui_liste', 'public.est_qui_valide(qui)');

-- ------------------------------------------------------------------ 2. Les cadenas (déclencheurs de garde)
-- La liste des personnes ne s'écrit PAS par la porte (ni par un robot, ni par un compte qui en hérite) : le propriétaire de la base seul, au geste d'installation.
create or replace function public.tresorerie_acces_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_roles text[] := array['porte', 'robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'];
  v_applicatif boolean := current_user::text = any (v_roles)
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (v_roles) and pg_has_role(current_user, r.oid, 'USAGE')));
begin
  if v_applicatif then
    raise exception 'La liste des personnes qui voient la trésorerie se règle à l''installation, par le propriétaire de la base' using errcode = 'P0001', detail = 'tresorerie_acces_proprietaire';
  end if;
  return new;
end $$;
drop trigger if exists ab_tresorerie_acces_garde on public.tresorerie_acces;
create trigger ab_tresorerie_acces_garde before insert or update on public.tresorerie_acces for each row execute function public.tresorerie_acces_garde();

-- Les autres tables ne s'écrivent QUE par les fonctions du module (marque transactionnelle posée par elles, jamais un rôle de robot). La date lue d'une échéance
-- se pose une fois et ne s'écrase plus.
create or replace function public.tresorerie_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_roles text[] := array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'];
  v_robot boolean := current_user::text = any (v_roles)
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (v_roles) and pg_has_role(current_user, r.oid, 'USAGE')));
begin
  if v_robot or coalesce(current_setting('app.tresorerie_porte', true), '') <> '1' then
    raise exception 'La trésorerie ne s''écrit que par ses boutons' using errcode = 'P0001', detail = 'tresorerie_par_fonction';
  end if;
  if tg_table_name = 'tresorerie_echeances' and tg_op = 'UPDATE' then
    if old.date_lue is not null and new.date_lue is distinct from old.date_lue then
      raise exception 'La date lue sur la facture ne s''écrase pas : la nouvelle date s''écrit à côté' using errcode = 'P0001', detail = 'date_lue_figee';
    end if;
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_soldes', 'tresorerie_historique'] loop
    execute format('drop trigger if exists ab_tresorerie_garde on public.%I', t);
    execute format('create trigger ab_tresorerie_garde before insert or update on public.%I for each row execute function public.tresorerie_garde()', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ 3. La règle de sécurité par ligne « restrictive » (toute la condition vit dans la fonction)
do $$
declare t text;
begin
  foreach t in array array['tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_soldes', 'tresorerie_historique'] loop
    execute format('drop policy if exists tresorerie_acces_ouvert on public.%I', t);
    execute format('create policy tresorerie_acces_ouvert on public.%I as restrictive for all to public using (public.tresorerie_acces_ouvert()) with check (public.tresorerie_acces_ouvert())', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ 4. Les fonctions d'écriture
-- Entrée commune : contrôle l'accès (porte, voie écran, personne listée), pose la marque transactionnelle, rend la personne. Sortie : retire la marque.
-- Une fonction du module n'en appelle jamais une autre (la sortie de la seconde retirerait la marque de la première) : elles partagent ces aides.
create or replace function public.tresorerie_entrer() returns text
language plpgsql
set search_path = public, pg_temp as $$
begin
  if not public.tresorerie_acces_ouvert() then
    raise exception 'Accès refusé.' using errcode = 'P0001', detail = 'acces_refuse';
  end if;
  perform set_config('app.tresorerie_porte', '1', true);
  return public.utilisateur_courant();
end $$;

create or replace function public.tresorerie_sortir() returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform set_config('app.tresorerie_porte', '', true);
end $$;

create or replace function public.tresorerie_refuser(p_code text, p_message text) returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  raise exception '%', p_message using errcode = 'P0001', detail = p_code;
end $$;

create or replace function public.tresorerie_avertir(p_liste jsonb, p_code text, p_message text) returns jsonb
language sql immutable
set search_path = public, pg_temp as $$ select coalesce(p_liste, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('code', p_code, 'message', p_message)) $$;

create or replace function public.tresorerie_resultat(p_id uuid, p_avertissements jsonb) returns jsonb
language sql immutable
set search_path = public, pg_temp as $$ select jsonb_build_object('ok', true, 'id', p_id, 'avertissements', coalesce(p_avertissements, '[]'::jsonb)) $$;

-- Une ligne d'historique (heure : clock_timestamp(), jamais now() : même heure pour toute une transaction). La personne est toujours celle de la requête.
create or replace function public.tresorerie_historiser(p_action text, p_ligne uuid, p_echeance uuid, p_societe uuid, p_solde uuid, p_repetition uuid,
                                                        p_avant jsonb, p_apres jsonb, p_annule uuid default null) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  insert into public.tresorerie_historique (ligne_id, echeance_id, societe_id, solde_id, repetition_id, action, qui, quand, avant, apres, annule_id)
  values (p_ligne, p_echeance, p_societe, p_solde, p_repetition, p_action, public.utilisateur_courant(), clock_timestamp(), p_avant, p_apres, p_annule)
  returning id into v_id;
  return v_id;
end $$;

-- Un nom « simplifié » pour reconnaître deux orthographes proches (casse, espaces, ponctuation).
create or replace function public.tresorerie_nom_simple(p text) returns text
language sql immutable
set search_path = public, pg_temp as $$ select regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]', '', 'g') $$;

-- Société : création et modification.
create or replace function public.tresorerie_creer_societe(p_nom text, p_sens text, p_famille text default 'normal', p_salaires boolean default false, p_fournisseur_id uuid default null)
returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_nom text := btrim(coalesce(p_nom, '')); v_id uuid; v_av jsonb := '[]'::jsonb;
begin
  if v_nom = '' then perform public.tresorerie_refuser('nom_obligatoire', 'Donne un nom à la société'); end if;
  if p_sens is null or p_sens not in ('client', 'fournisseur') then
    perform public.tresorerie_refuser('sens_invalide', 'Dis si c''est un client ou un fournisseur');
  end if;
  if coalesce(p_famille, 'normal') not in ('normal', 'cotisations', 'tva') then perform public.tresorerie_refuser('famille_invalide', 'Famille inconnue'); end if;
  if p_fournisseur_id is not null and not exists (select 1 from public.fournisseurs f where f.id = p_fournisseur_id) then
    perform public.tresorerie_refuser('fournisseur_introuvable', 'Fournisseur introuvable');
  end if;
  if exists (select 1 from public.tresorerie_societes s where s.archive_le is null and lower(btrim(s.nom)) = lower(v_nom)) then
    perform public.tresorerie_refuser('societe_existe', 'Cette société existe déjà');
  end if;
  if p_fournisseur_id is not null and exists (select 1 from public.tresorerie_societes s where s.archive_le is null and s.fournisseur_id = p_fournisseur_id) then
    perform public.tresorerie_refuser('societe_existe', 'Ce fournisseur a déjà sa société');
  end if;
  if exists (select 1 from public.tresorerie_societes s where s.archive_le is null and public.tresorerie_nom_simple(s.nom) = public.tresorerie_nom_simple(v_nom)) then
    v_av := public.tresorerie_avertir(v_av, 'nom_proche', 'Une société au nom très proche existe déjà');
  end if;
  insert into public.tresorerie_societes (nom, sens, famille, salaires, fournisseur_id)
  values (v_nom, p_sens, coalesce(p_famille, 'normal'), coalesce(p_salaires, false), p_fournisseur_id) returning id into v_id;
  perform public.tresorerie_historiser('creer_societe', null, null, v_id, null, null, null,
    jsonb_build_object('nom', v_nom, 'sens', p_sens, 'famille', coalesce(p_famille, 'normal'), 'salaires', coalesce(p_salaires, false), 'fournisseur_id', p_fournisseur_id));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(v_id, v_av);
end $$;

-- Champs permis : nom, sens, famille, salaires.
create or replace function public.tresorerie_modifier_societe(p_id uuid, p_champs jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_s public.tresorerie_societes%rowtype; v_inconnu text; v_nom text; v_sens text; v_famille text; v_sal boolean; v_av jsonb := '[]'::jsonb;
begin
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' or p_champs = '{}'::jsonb then perform public.tresorerie_refuser('champ_inconnu', 'Rien à modifier'); end if;
  select k into v_inconnu from jsonb_object_keys(p_champs) k where k <> all (array['nom', 'sens', 'famille', 'salaires']) order by k limit 1;
  if v_inconnu is not null then perform public.tresorerie_refuser('champ_inconnu', 'Ce champ ne se modifie pas ici : ' || v_inconnu); end if;
  select * into v_s from public.tresorerie_societes where id = p_id for update;
  if not found or v_s.archive_le is not null then perform public.tresorerie_refuser('societe_introuvable', 'Société introuvable'); end if;
  v_nom := case when p_champs ? 'nom' then btrim(coalesce(p_champs ->> 'nom', '')) else v_s.nom end;
  v_sens := case when p_champs ? 'sens' then p_champs ->> 'sens' else v_s.sens end;
  v_famille := case when p_champs ? 'famille' then p_champs ->> 'famille' else v_s.famille end;
  v_sal := case when p_champs ? 'salaires' then (p_champs ->> 'salaires')::boolean else v_s.salaires end;
  if v_nom = '' then perform public.tresorerie_refuser('nom_obligatoire', 'Donne un nom à la société'); end if;
  if v_sens not in ('client', 'fournisseur') then perform public.tresorerie_refuser('sens_invalide', 'Dis si c''est un client ou un fournisseur'); end if;
  if v_famille not in ('normal', 'cotisations', 'tva') then perform public.tresorerie_refuser('famille_invalide', 'Famille inconnue'); end if;
  if exists (select 1 from public.tresorerie_societes s where s.id <> p_id and s.archive_le is null and lower(btrim(s.nom)) = lower(v_nom)) then
    perform public.tresorerie_refuser('societe_existe', 'Cette société existe déjà');
  end if;
  if v_nom is distinct from v_s.nom and exists (select 1 from public.tresorerie_societes s where s.id <> p_id and s.archive_le is null
                                               and public.tresorerie_nom_simple(s.nom) = public.tresorerie_nom_simple(v_nom)) then
    v_av := public.tresorerie_avertir(v_av, 'nom_proche', 'Une société au nom très proche existe déjà');
  end if;
  update public.tresorerie_societes set nom = v_nom, sens = v_sens, famille = v_famille, salaires = v_sal where id = p_id;
  perform public.tresorerie_historiser('modifier_societe', null, null, p_id, null, null,
    jsonb_build_object('nom', v_s.nom, 'sens', v_s.sens, 'famille', v_s.famille, 'salaires', v_s.salaires),
    jsonb_build_object('nom', v_nom, 'sens', v_sens, 'famille', v_famille, 'salaires', v_sal));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_id, v_av);
end $$;

-- Ligne saisie + échéance de rang 1 (date saisie = la date donnée).
create or replace function public.tresorerie_ajouter_ligne(p_societe_id uuid, p_numero text, p_date_piece date, p_montant_ttc numeric, p_avoir boolean default false,
                                                           p_date_echeance date default null, p_moyen text default null, p_urgent boolean default false) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_numero text := nullif(btrim(coalesce(p_numero, '')), ''); v_l uuid; v_e uuid; v_av jsonb := '[]'::jsonb;
begin
  if not exists (select 1 from public.tresorerie_societes s where s.id = p_societe_id and s.archive_le is null) then
    perform public.tresorerie_refuser('societe_introuvable', 'Société introuvable');
  end if;
  if p_montant_ttc is null or p_montant_ttc < 0 or p_montant_ttc >= 10000000000 then perform public.tresorerie_refuser('montant_invalide', 'Le montant doit être un nombre positif'); end if;
  if p_moyen is not null and p_moyen not in ('virement', 'prelevement', 'cb', 'cheque', 'traite') then perform public.tresorerie_refuser('moyen_invalide', 'Moyen de paiement inconnu'); end if;
  if v_numero is not null and exists (select 1 from public.tresorerie_lignes l where l.societe_id = p_societe_id and l.numero = v_numero and l.archive_le is null) then
    v_av := public.tresorerie_avertir(v_av, 'doublon_probable', 'Une pièce de cette société porte déjà ce numéro');
  end if;
  if p_date_echeance is not null and p_date_echeance < public.tresorerie_aujourdhui() then
    v_av := public.tresorerie_avertir(v_av, 'date_passee', 'Cette date est déjà passée');
  end if;
  insert into public.tresorerie_lignes (societe_id, numero, date_piece, montant_ttc, avoir, urgent, origine)
  values (p_societe_id, v_numero, p_date_piece, round(p_montant_ttc, 2), coalesce(p_avoir, false), coalesce(p_urgent, false), 'saisie') returning id into v_l;
  insert into public.tresorerie_echeances (ligne_id, rang, date_saisie, moyen) values (v_l, 1, p_date_echeance, p_moyen) returning id into v_e;
  perform public.tresorerie_historiser('creer_ligne', v_l, v_e, p_societe_id, null, null, null,
    jsonb_build_object('numero', v_numero, 'date_piece', p_date_piece, 'montant_ttc', round(p_montant_ttc, 2), 'avoir', coalesce(p_avoir, false),
                       'date_echeance', p_date_echeance, 'moyen', p_moyen, 'urgent', coalesce(p_urgent, false)));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(v_l, v_av) || jsonb_build_object('echeance_id', v_e);
end $$;

-- Ligne d'une facture d'Achats : ni numéro, ni date, ni montant (lus dans Achats), une échéance de rang 1 sans date. Rejouable. La brique que la PR 2 appellera.
create or replace function public.tresorerie_ajouter_ligne_facture(p_facture_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_l uuid; v_e uuid;
begin
  if not exists (select 1 from public.factures_identite i where i.id = p_facture_id) then perform public.tresorerie_refuser('facture_introuvable', 'Facture introuvable'); end if;
  -- Une seule ligne par facture, même si deux appels arrivent en même temps : l'index unique tranche, le perdant relit la ligne du gagnant.
  insert into public.tresorerie_lignes (facture_id, origine) values (p_facture_id, 'achats')
    on conflict (espace_id, facture_id) where facture_id is not null do nothing
    returning id into v_l;
  if v_l is null then
    select l.id into v_l from public.tresorerie_lignes l where l.facture_id = p_facture_id;
    perform public.tresorerie_sortir();
    return public.tresorerie_resultat(v_l, '[]'::jsonb) || jsonb_build_object('existait', true);
  end if;
  insert into public.tresorerie_echeances (ligne_id, rang) values (v_l, 1) returning id into v_e;
  perform public.tresorerie_historiser('creer_ligne', v_l, v_e, null, null, null, null, jsonb_build_object('facture_id', p_facture_id, 'origine', 'achats'));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(v_l, '[]'::jsonb) || jsonb_build_object('echeance_id', v_e, 'existait', false);
end $$;

-- Cocher « payée / reçue » : date par défaut = aujourd'hui à Paris ; coche_le = l'instant de la case (sert au solde, ne bouge pas si on corrige la date ensuite).
create or replace function public.tresorerie_regler(p_echeance_id uuid, p_date date default null, p_moyen text default null) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_e public.tresorerie_echeances%rowtype; v_date date := coalesce(p_date, public.tresorerie_aujourdhui()); v_moyen text;
begin
  select * into v_e from public.tresorerie_echeances where id = p_echeance_id for update;
  if not found then perform public.tresorerie_refuser('echeance_introuvable', 'Échéance introuvable'); end if;
  if v_e.remplacee_le is not null then perform public.tresorerie_refuser('echeance_remplacee', 'Cette échéance a été remplacée'); end if;
  if exists (select 1 from public.tresorerie_lignes l where l.id = v_e.ligne_id and l.archive_le is not null) then perform public.tresorerie_refuser('ligne_retiree', 'Cette ligne est retirée'); end if;
  if v_e.delegation then perform public.tresorerie_refuser('delegation_active', 'Cette échéance est payée par le client : retire d''abord cette marque'); end if;
  if p_moyen is not null and p_moyen not in ('virement', 'prelevement', 'cb', 'cheque', 'traite') then perform public.tresorerie_refuser('moyen_invalide', 'Moyen de paiement inconnu'); end if;
  v_moyen := coalesce(p_moyen, v_e.moyen);
  if v_e.regle_le is null then
    update public.tresorerie_echeances set regle_le = v_date, coche_le = clock_timestamp(), coche_par = v_qui, moyen = v_moyen where id = p_echeance_id;
  else
    -- Déjà réglée : on corrige seulement la date (et le moyen) ; l'instant de la case ne bouge pas.
    update public.tresorerie_echeances set regle_le = v_date, moyen = v_moyen where id = p_echeance_id;
  end if;
  perform public.tresorerie_historiser('regler', v_e.ligne_id, p_echeance_id, null, null, null,
    jsonb_build_object('regle_le', v_e.regle_le, 'coche_le', v_e.coche_le, 'coche_par', v_e.coche_par, 'moyen', v_e.moyen),
    jsonb_build_object('regle_le', v_date, 'moyen', v_moyen));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_echeance_id, '[]'::jsonb);
end $$;

create or replace function public.tresorerie_remettre_a_payer(p_echeance_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_e public.tresorerie_echeances%rowtype;
begin
  select * into v_e from public.tresorerie_echeances where id = p_echeance_id for update;
  if not found then perform public.tresorerie_refuser('echeance_introuvable', 'Échéance introuvable'); end if;
  if v_e.remplacee_le is not null then perform public.tresorerie_refuser('echeance_remplacee', 'Cette échéance a été remplacée'); end if;
  if exists (select 1 from public.tresorerie_lignes l where l.id = v_e.ligne_id and l.archive_le is not null) then perform public.tresorerie_refuser('ligne_retiree', 'Cette ligne est retirée'); end if;
  if v_e.regle_le is not null then
    update public.tresorerie_echeances set regle_le = null, coche_le = null, coche_par = null where id = p_echeance_id;
    perform public.tresorerie_historiser('remettre_a_payer', v_e.ligne_id, p_echeance_id, null, null, null,
      jsonb_build_object('regle_le', v_e.regle_le, 'coche_le', v_e.coche_le, 'coche_par', v_e.coche_par, 'moyen', v_e.moyen),
      jsonb_build_object('regle_le', null, 'coche_le', null));
  end if;
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_echeance_id, '[]'::jsonb);
end $$;

-- Changer la date : écrit date_saisie (jamais date_lue). Avertit au deuxième changement d'une lettre de change seulement.
create or replace function public.tresorerie_changer_date(p_echeance_id uuid, p_date date) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_e public.tresorerie_echeances%rowtype; v_av jsonb := '[]'::jsonb;
begin
  if p_date is null then perform public.tresorerie_refuser('date_obligatoire', 'Donne une date'); end if;
  select * into v_e from public.tresorerie_echeances where id = p_echeance_id for update;
  if not found then perform public.tresorerie_refuser('echeance_introuvable', 'Échéance introuvable'); end if;
  if v_e.remplacee_le is not null then perform public.tresorerie_refuser('echeance_remplacee', 'Cette échéance a été remplacée'); end if;
  if exists (select 1 from public.tresorerie_lignes l where l.id = v_e.ligne_id and l.archive_le is not null) then perform public.tresorerie_refuser('ligne_retiree', 'Cette ligne est retirée'); end if;
  if v_e.moyen = 'traite' and exists (select 1 from public.tresorerie_historique h where h.echeance_id = p_echeance_id and h.action = 'changer_date'
                                         and not exists (select 1 from public.tresorerie_historique d where d.annule_id = h.id)) then
    v_av := public.tresorerie_avertir(v_av, 'traite_deja_decalee', 'Cette lettre de change a déjà été décalée une fois');
  end if;
  if p_date < public.tresorerie_aujourdhui() then v_av := public.tresorerie_avertir(v_av, 'date_passee', 'Cette date est déjà passée'); end if;
  update public.tresorerie_echeances set date_saisie = p_date where id = p_echeance_id;
  perform public.tresorerie_historiser('changer_date', v_e.ligne_id, p_echeance_id, null, null, null,
    jsonb_build_object('date_saisie', v_e.date_saisie, 'date_lue', v_e.date_lue), jsonb_build_object('date_saisie', p_date));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_echeance_id, v_av);
end $$;

-- « Payer en plusieurs fois » et « Redécouper le reste » : les échéances non réglées sont marquées remplacées (jamais supprimées), les parts neuves prennent les rangs
-- suivants ceux qui restent ; les réglées gardent leur rang. Un total qui ne tombe pas juste = un avertissement, pas un refus.
-- parts : [ { "date": "2027-01-31", "montant": 100 }, ... ]
create or replace function public.tresorerie_decouper_interne(p_ligne_id uuid, p_parts jsonb, p_action text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_l public.tresorerie_lignes%rowtype; v_part jsonb; v_rang integer; v_montant numeric; v_total numeric := 0; v_pieces numeric; v_deja numeric; v_moyen text;
        v_avant jsonb; v_apres jsonb := '[]'::jsonb; v_id uuid; v_av jsonb := '[]'::jsonb; v_date date;
begin
  select * into v_l from public.tresorerie_lignes where id = p_ligne_id for update;
  if not found then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  if v_l.archive_le is not null then perform public.tresorerie_refuser('ligne_retiree', 'Cette ligne est retirée'); end if;
  if exists (select 1 from public.tresorerie_echeances e where e.ligne_id = p_ligne_id and e.remplacee_le is null and e.delegation) then
    perform public.tresorerie_refuser('delegation_active', 'Une part est payée par le client (délégation) : on ne découpe pas cette ligne');
  end if;
  if p_parts is null or jsonb_typeof(p_parts) <> 'array' or jsonb_array_length(p_parts) = 0 then perform public.tresorerie_refuser('parts_invalides', 'Donne au moins une part'); end if;
  for v_part in select * from jsonb_array_elements(p_parts) loop
    if jsonb_typeof(v_part) <> 'object' or jsonb_typeof(v_part -> 'montant') is distinct from 'number' or (v_part ->> 'montant')::numeric <= 0 then
      perform public.tresorerie_refuser('parts_invalides', 'Chaque part a un montant positif');
    end if;
    if v_part ->> 'date' is not null and (v_part ->> 'date') !~ '^\d{4}-\d{2}-\d{2}$' then perform public.tresorerie_refuser('parts_invalides', 'Une date de part n''est pas valide'); end if;
    v_total := v_total + (v_part ->> 'montant')::numeric;
  end loop;
  -- Le montant de la pièce (lu dans Achats pour une ligne d'Achats), moins ce qui est déjà réglé (ces parts-là restent).
  v_pieces := coalesce(v_l.montant_ttc, (select f.montant_ttc from public.factures f where f.id = v_l.facture_id));
  select coalesce(sum(coalesce(e.montant, v_pieces)), 0) into v_deja from public.tresorerie_echeances e where e.ligne_id = p_ligne_id and e.remplacee_le is null and e.regle_le is not null;
  select (array_agg(e.moyen order by e.rang) filter (where e.regle_le is null))[1] into v_moyen from public.tresorerie_echeances e where e.ligne_id = p_ligne_id and e.remplacee_le is null;
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'rang', e.rang, 'montant', e.montant, 'date_saisie', e.date_saisie, 'date_lue', e.date_lue, 'moyen', e.moyen) order by e.rang), '[]'::jsonb)
    into v_avant from public.tresorerie_echeances e where e.ligne_id = p_ligne_id and e.remplacee_le is null and e.regle_le is null;
  update public.tresorerie_echeances set remplacee_le = clock_timestamp() where ligne_id = p_ligne_id and remplacee_le is null and regle_le is null;
  select coalesce(max(e.rang), 0) into v_rang from public.tresorerie_echeances e where e.ligne_id = p_ligne_id and e.remplacee_le is null;
  for v_part in select * from jsonb_array_elements(p_parts) loop
    v_rang := v_rang + 1;
    v_date := nullif(v_part ->> 'date', '')::date;
    v_montant := round((v_part ->> 'montant')::numeric, 2);
    insert into public.tresorerie_echeances (ligne_id, rang, montant, date_saisie, moyen) values (p_ligne_id, v_rang, v_montant, v_date, v_moyen) returning id into v_id;
    v_apres := v_apres || jsonb_build_array(jsonb_build_object('id', v_id, 'rang', v_rang, 'montant', v_montant, 'date_saisie', v_date));
  end loop;
  if v_pieces is not null and abs((v_total + v_deja) - v_pieces) > 0.005 then
    v_av := public.tresorerie_avertir(v_av, 'total_different', 'Le total des parts ne correspond pas au montant de la pièce');
  end if;
  perform public.tresorerie_historiser(p_action, p_ligne_id, null, null, null, null, v_avant, v_apres);
  return public.tresorerie_resultat(p_ligne_id, v_av) || jsonb_build_object('parts', v_apres);
end $$;

create or replace function public.tresorerie_decouper(p_ligne_id uuid, p_parts jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_r jsonb;
begin
  v_r := public.tresorerie_decouper_interne(p_ligne_id, p_parts, 'decouper');
  perform public.tresorerie_sortir();
  return v_r;
end $$;

create or replace function public.tresorerie_redecouper_reste(p_ligne_id uuid, p_parts jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_r jsonb;
begin
  v_r := public.tresorerie_decouper_interne(p_ligne_id, p_parts, 'redecouper');
  perform public.tresorerie_sortir();
  return v_r;
end $$;

create or replace function public.tresorerie_marquer_urgent(p_ligne_id uuid, p_urgent boolean) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_l public.tresorerie_lignes%rowtype;
begin
  select * into v_l from public.tresorerie_lignes where id = p_ligne_id for update;
  if not found then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  if v_l.archive_le is not null then perform public.tresorerie_refuser('ligne_retiree', 'Cette ligne est retirée'); end if;
  if v_l.urgent is distinct from coalesce(p_urgent, false) then
    update public.tresorerie_lignes set urgent = coalesce(p_urgent, false) where id = p_ligne_id;
    perform public.tresorerie_historiser('urgent', p_ligne_id, null, null, null, null, jsonb_build_object('urgent', v_l.urgent), jsonb_build_object('urgent', coalesce(p_urgent, false)));
  end if;
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_ligne_id, '[]'::jsonb);
end $$;

-- Corriger une ligne. Champs : montant_ttc, date_piece, numero, societe_id, avoir (ligne SAISIE seulement ; pour une ligne d'Achats : « à corriger dans Achats »),
-- date_echeance et moyen (appliqués aux échéances non réglées de la ligne), urgent, a_confirmer.
create or replace function public.tresorerie_corriger_ligne(p_ligne_id uuid, p_champs jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_l public.tresorerie_lignes%rowtype; v_inconnu text; v_av jsonb := '[]'::jsonb; v_avant jsonb; v_apres jsonb := '{}'::jsonb;
        v_ech jsonb; v_numero text; v_montant numeric; v_societe uuid; v_date date; v_moyen text;
begin
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' or p_champs = '{}'::jsonb then perform public.tresorerie_refuser('champ_inconnu', 'Rien à corriger'); end if;
  select k into v_inconnu from jsonb_object_keys(p_champs) k
   where k <> all (array['montant_ttc', 'date_piece', 'numero', 'societe_id', 'avoir', 'date_echeance', 'moyen', 'urgent', 'a_confirmer']) order by k limit 1;
  if v_inconnu is not null then perform public.tresorerie_refuser('champ_inconnu', 'Ce champ ne se corrige pas ici : ' || v_inconnu); end if;
  select * into v_l from public.tresorerie_lignes where id = p_ligne_id for update;
  if not found then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  if v_l.archive_le is not null then perform public.tresorerie_refuser('ligne_retiree', 'Cette ligne est retirée'); end if;
  if v_l.facture_id is not null and (p_champs ?| array['numero', 'date_piece', 'montant_ttc', 'societe_id', 'avoir']) then
    perform public.tresorerie_refuser('champ_achats', 'Ce champ se corrige dans Achats');
  end if;
  v_numero := case when p_champs ? 'numero' then nullif(btrim(coalesce(p_champs ->> 'numero', '')), '') else v_l.numero end;
  v_montant := case when p_champs ? 'montant_ttc' then (p_champs ->> 'montant_ttc')::numeric else v_l.montant_ttc end;
  v_societe := case when p_champs ? 'societe_id' then (p_champs ->> 'societe_id')::uuid else v_l.societe_id end;
  v_moyen := case when p_champs ? 'moyen' then p_champs ->> 'moyen' else null end;
  v_date := case when p_champs ? 'date_echeance' then (p_champs ->> 'date_echeance')::date else null end;
  if p_champs ? 'date_echeance' and (select count(*) from public.tresorerie_echeances e where e.ligne_id = p_ligne_id and e.remplacee_le is null) > 1 then
    perform public.tresorerie_refuser('plusieurs_parts', 'Cette ligne a plusieurs parts : change la date de chaque part');
  end if;
  if v_l.facture_id is null and (v_montant is null or v_montant < 0 or v_montant >= 10000000000) then perform public.tresorerie_refuser('montant_invalide', 'Le montant doit être un nombre positif'); end if;
  if p_champs ? 'societe_id' and not exists (select 1 from public.tresorerie_societes s where s.id = v_societe and s.archive_le is null) then
    perform public.tresorerie_refuser('societe_introuvable', 'Société introuvable');
  end if;
  if v_moyen is not null and v_moyen not in ('virement', 'prelevement', 'cb', 'cheque', 'traite') then perform public.tresorerie_refuser('moyen_invalide', 'Moyen de paiement inconnu'); end if;
  if v_l.facture_id is null and v_numero is not null and p_champs ? 'numero'
     and exists (select 1 from public.tresorerie_lignes x where x.id <> p_ligne_id and x.societe_id = v_societe and x.numero = v_numero and x.archive_le is null) then
    v_av := public.tresorerie_avertir(v_av, 'doublon_probable', 'Une pièce de cette société porte déjà ce numéro');
  end if;
  if v_date is not null and v_date < public.tresorerie_aujourdhui() then v_av := public.tresorerie_avertir(v_av, 'date_passee', 'Cette date est déjà passée'); end if;
  -- L'avant complet (pour « Défaire ») : la ligne et les échéances non réglées touchées.
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'date_saisie', e.date_saisie, 'moyen', e.moyen) order by e.rang), '[]'::jsonb) into v_ech
    from public.tresorerie_echeances e where e.ligne_id = p_ligne_id and e.remplacee_le is null and e.regle_le is null;
  v_avant := jsonb_build_object('ligne', jsonb_build_object('numero', v_l.numero, 'date_piece', v_l.date_piece, 'montant_ttc', v_l.montant_ttc, 'societe_id', v_l.societe_id,
                                                           'avoir', v_l.avoir, 'urgent', v_l.urgent, 'a_confirmer', v_l.a_confirmer), 'echeances', v_ech);
  update public.tresorerie_lignes set
    numero = v_numero,
    date_piece = case when p_champs ? 'date_piece' then (p_champs ->> 'date_piece')::date else date_piece end,
    montant_ttc = case when v_l.facture_id is null then round(v_montant, 2) else montant_ttc end,
    societe_id = v_societe,
    avoir = case when p_champs ? 'avoir' then (p_champs ->> 'avoir')::boolean else avoir end,
    urgent = case when p_champs ? 'urgent' then (p_champs ->> 'urgent')::boolean else urgent end,
    a_confirmer = case when p_champs ? 'a_confirmer' then (p_champs ->> 'a_confirmer')::boolean else a_confirmer end
   where id = p_ligne_id;
  if p_champs ? 'date_echeance' then
    update public.tresorerie_echeances set date_saisie = v_date where ligne_id = p_ligne_id and remplacee_le is null and regle_le is null;
  end if;
  if p_champs ? 'moyen' then
    update public.tresorerie_echeances set moyen = v_moyen where ligne_id = p_ligne_id and remplacee_le is null and regle_le is null;
  end if;
  v_apres := p_champs;
  perform public.tresorerie_historiser('corriger', p_ligne_id, null, v_societe, null, null, v_avant, v_apres);
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_ligne_id, v_av);
end $$;

-- « Payée par le client » (délégation) : la ligne reste visible jusque-là, jamais « en retard », sans effet sur le solde.
create or replace function public.tresorerie_delegation(p_echeance_id uuid, p_delegation boolean) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_e public.tresorerie_echeances%rowtype;
begin
  select * into v_e from public.tresorerie_echeances where id = p_echeance_id for update;
  if not found then perform public.tresorerie_refuser('echeance_introuvable', 'Échéance introuvable'); end if;
  if v_e.remplacee_le is not null then perform public.tresorerie_refuser('echeance_remplacee', 'Cette échéance a été remplacée'); end if;
  if exists (select 1 from public.tresorerie_lignes l where l.id = v_e.ligne_id and l.archive_le is not null) then perform public.tresorerie_refuser('ligne_retiree', 'Cette ligne est retirée'); end if;
  if coalesce(p_delegation, false) and v_e.regle_le is not null then perform public.tresorerie_refuser('delegation_active', 'Cette échéance est déjà cochée payée'); end if;
  if v_e.delegation is distinct from coalesce(p_delegation, false) then
    update public.tresorerie_echeances set delegation = coalesce(p_delegation, false),
           delegation_payee_le = case when coalesce(p_delegation, false) then delegation_payee_le else null end where id = p_echeance_id;
    perform public.tresorerie_historiser('delegation', v_e.ligne_id, p_echeance_id, null, null, null,
      jsonb_build_object('delegation', v_e.delegation, 'delegation_payee_le', v_e.delegation_payee_le),
      jsonb_build_object('delegation', coalesce(p_delegation, false), 'delegation_payee_le', case when coalesce(p_delegation, false) then v_e.delegation_payee_le end));
  end if;
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_echeance_id, '[]'::jsonb);
end $$;

create or replace function public.tresorerie_delegation_payee(p_echeance_id uuid, p_date date default null) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_e public.tresorerie_echeances%rowtype; v_date date := coalesce(p_date, public.tresorerie_aujourdhui());
begin
  select * into v_e from public.tresorerie_echeances where id = p_echeance_id for update;
  if not found then perform public.tresorerie_refuser('echeance_introuvable', 'Échéance introuvable'); end if;
  if v_e.remplacee_le is not null then perform public.tresorerie_refuser('echeance_remplacee', 'Cette échéance a été remplacée'); end if;
  if not v_e.delegation then perform public.tresorerie_refuser('pas_en_delegation', 'Cette échéance n''est pas payée par le client'); end if;
  update public.tresorerie_echeances set delegation_payee_le = v_date where id = p_echeance_id;
  perform public.tresorerie_historiser('delegation_payee', v_e.ligne_id, p_echeance_id, null, null, null,
    jsonb_build_object('delegation_payee_le', v_e.delegation_payee_le), jsonb_build_object('delegation_payee_le', v_date));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_echeance_id, '[]'::jsonb);
end $$;

-- Retirer (la raison est obligatoire ; rien n'est supprimé) et remettre.
create or replace function public.tresorerie_retirer_ligne(p_ligne_id uuid, p_raison text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_l public.tresorerie_lignes%rowtype; v_raison text := btrim(coalesce(p_raison, ''));
begin
  if v_raison = '' then perform public.tresorerie_refuser('raison_obligatoire', 'Dis pourquoi tu retires cette ligne'); end if;
  select * into v_l from public.tresorerie_lignes where id = p_ligne_id for update;
  if not found then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  if v_l.archive_le is null then
    update public.tresorerie_lignes set archive_le = now(), commentaire_retrait = v_raison where id = p_ligne_id;
    perform public.tresorerie_historiser('retirer', p_ligne_id, null, null, null, null,
      jsonb_build_object('archive', false, 'commentaire_retrait', v_l.commentaire_retrait), jsonb_build_object('archive', true, 'commentaire_retrait', v_raison));
  end if;
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_ligne_id, '[]'::jsonb);
end $$;

create or replace function public.tresorerie_remettre_ligne(p_ligne_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_l public.tresorerie_lignes%rowtype;
begin
  select * into v_l from public.tresorerie_lignes where id = p_ligne_id for update;
  if not found then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  if v_l.archive_le is not null then
    update public.tresorerie_lignes set archive_le = null where id = p_ligne_id;
    perform public.tresorerie_historiser('remettre', p_ligne_id, null, null, null, null,
      jsonb_build_object('archive', true, 'commentaire_retrait', v_l.commentaire_retrait), jsonb_build_object('archive', false));
  end if;
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_ligne_id, '[]'::jsonb);
end $$;

-- « Défaire » le DERNIER changement d'une ligne (les changements déjà défaits et les « défaire » eux-mêmes ne comptent pas), pour les actions dont l'« avant » est complet.
create or replace function public.tresorerie_defaire(p_historique_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_h public.tresorerie_historique%rowtype; v_a jsonb; v_e jsonb; v_hid uuid;
begin
  select * into v_h from public.tresorerie_historique where id = p_historique_id;
  if not found or v_h.ligne_id is null or v_h.action <> all (array['changer_date', 'regler', 'remettre_a_payer', 'urgent', 'delegation', 'corriger', 'retirer', 'remettre']) then
    perform public.tresorerie_refuser('defaire_impossible', 'Ce changement ne peut pas être défait');
  end if;
  -- Verrou de la ligne AVANT les deux contrôles : deux « Défaire » du même changement ne passent pas tous les deux.
  perform 1 from public.tresorerie_lignes where id = v_h.ligne_id for update;
  if exists (select 1 from public.tresorerie_historique d where d.annule_id = v_h.id) then
    perform public.tresorerie_refuser('defaire_impossible', 'Ce changement est déjà défait');
  end if;
  if exists (select 1 from public.tresorerie_historique x
              where x.ligne_id = v_h.ligne_id and x.ordre > v_h.ordre and x.action <> 'defaire' and not exists (select 1 from public.tresorerie_historique d where d.annule_id = x.id)) then
    perform public.tresorerie_refuser('defaire_impossible', 'Seul le dernier changement de la ligne peut être défait');
  end if;
  v_a := v_h.avant;
  if v_h.action = 'changer_date' then
    update public.tresorerie_echeances set date_saisie = (v_a ->> 'date_saisie')::date where id = v_h.echeance_id;
  elsif v_h.action in ('regler', 'remettre_a_payer') then
    update public.tresorerie_echeances set regle_le = (v_a ->> 'regle_le')::date, coche_le = (v_a ->> 'coche_le')::timestamptz, coche_par = v_a ->> 'coche_par', moyen = v_a ->> 'moyen'
     where id = v_h.echeance_id;
  elsif v_h.action = 'urgent' then
    update public.tresorerie_lignes set urgent = (v_a ->> 'urgent')::boolean where id = v_h.ligne_id;
  elsif v_h.action = 'delegation' then
    update public.tresorerie_echeances set delegation = (v_a ->> 'delegation')::boolean, delegation_payee_le = (v_a ->> 'delegation_payee_le')::date where id = v_h.echeance_id;
  elsif v_h.action = 'corriger' then
    update public.tresorerie_lignes set numero = v_a -> 'ligne' ->> 'numero', date_piece = (v_a -> 'ligne' ->> 'date_piece')::date,
           montant_ttc = (v_a -> 'ligne' ->> 'montant_ttc')::numeric, societe_id = (v_a -> 'ligne' ->> 'societe_id')::uuid, avoir = (v_a -> 'ligne' ->> 'avoir')::boolean,
           urgent = (v_a -> 'ligne' ->> 'urgent')::boolean, a_confirmer = (v_a -> 'ligne' ->> 'a_confirmer')::boolean
     where id = v_h.ligne_id;
    for v_e in select * from jsonb_array_elements(v_a -> 'echeances') loop
      update public.tresorerie_echeances set date_saisie = (v_e ->> 'date_saisie')::date, moyen = v_e ->> 'moyen' where id = (v_e ->> 'id')::uuid;
    end loop;
  elsif v_h.action = 'retirer' then
    update public.tresorerie_lignes set archive_le = null, commentaire_retrait = v_a ->> 'commentaire_retrait' where id = v_h.ligne_id;
  elsif v_h.action = 'remettre' then
    update public.tresorerie_lignes set archive_le = now(), commentaire_retrait = v_a ->> 'commentaire_retrait' where id = v_h.ligne_id;
  end if;
  v_hid := public.tresorerie_historiser('defaire', v_h.ligne_id, v_h.echeance_id, v_h.societe_id, null, null, v_h.apres, v_h.avant, v_h.id);
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(v_hid, '[]'::jsonb);
end $$;

-- Le solde saisi : une ligne de plus à chaque saisie (l'historique des saisies reste). Le montant peut être négatif.
create or replace function public.tresorerie_saisir_solde(p_montant numeric, p_date date) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_id uuid;
begin
  if p_montant is null or abs(p_montant) >= 10000000000 then perform public.tresorerie_refuser('montant_invalide', 'Le solde doit être un nombre'); end if;
  if p_date is null then perform public.tresorerie_refuser('date_obligatoire', 'Donne la date du solde'); end if;
  insert into public.tresorerie_soldes (montant, date_solde, saisi_le) values (round(p_montant, 2), p_date, clock_timestamp()) returning id into v_id;
  perform public.tresorerie_historiser('solde', null, null, null, v_id, null, null, jsonb_build_object('montant', round(p_montant, 2), 'date_solde', p_date));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(v_id, '[]'::jsonb);
end $$;

-- Les dépenses qui reviennent : seulement la table et ces deux fonctions (la création automatique des lignes est la PR 5). La première date est le premier jour
-- du bon quantième à partir d'aujourd'hui ; un jour 29 à 31 vaut « dernier jour du mois ».
create or replace function public.tresorerie_creer_repetition(p_societe_id uuid, p_periodicite text, p_jour integer, p_montant numeric, p_moyen text default null, p_avoir boolean default false)
returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_id uuid; v_aujourdhui date := public.tresorerie_aujourdhui(); v_debut date; v_fin date; v_prochaine date;
begin
  if not exists (select 1 from public.tresorerie_societes s where s.id = p_societe_id and s.archive_le is null) then perform public.tresorerie_refuser('societe_introuvable', 'Société introuvable'); end if;
  if p_periodicite is null or p_periodicite not in ('mois', 'trimestre', 'annee') then perform public.tresorerie_refuser('periodicite_invalide', 'Périodicité inconnue'); end if;
  if p_jour is null or p_jour < 1 or p_jour > 31 then perform public.tresorerie_refuser('jour_invalide', 'Le jour va de 1 à 31'); end if;
  if p_montant is null or p_montant <= 0 or p_montant >= 10000000000 then perform public.tresorerie_refuser('montant_invalide', 'Le montant doit être un nombre positif'); end if;
  if p_moyen is not null and p_moyen not in ('virement', 'prelevement', 'cb', 'cheque', 'traite') then perform public.tresorerie_refuser('moyen_invalide', 'Moyen de paiement inconnu'); end if;
  v_debut := date_trunc('month', v_aujourdhui::timestamp)::date;
  v_fin := (v_debut + interval '1 month - 1 day')::date;
  v_prochaine := least(v_debut + (p_jour - 1), v_fin);
  if v_prochaine < v_aujourdhui then
    v_debut := (v_debut + interval '1 month')::date;
    v_fin := (v_debut + interval '1 month - 1 day')::date;
    v_prochaine := least(v_debut + (p_jour - 1), v_fin);
  end if;
  insert into public.tresorerie_repetitions (societe_id, periodicite, jour, montant, moyen, avoir, prochaine_le)
  values (p_societe_id, p_periodicite, p_jour, round(p_montant, 2), p_moyen, coalesce(p_avoir, false), v_prochaine) returning id into v_id;
  perform public.tresorerie_historiser('repetition', null, null, p_societe_id, null, v_id, null,
    jsonb_build_object('periodicite', p_periodicite, 'jour', p_jour, 'montant', round(p_montant, 2), 'moyen', p_moyen, 'avoir', coalesce(p_avoir, false), 'prochaine_le', v_prochaine));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(v_id, '[]'::jsonb);
end $$;

create or replace function public.tresorerie_arreter_repetition(p_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_r public.tresorerie_repetitions%rowtype;
begin
  select * into v_r from public.tresorerie_repetitions where id = p_id for update;
  if not found then perform public.tresorerie_refuser('repetition_introuvable', 'Dépense qui revient introuvable'); end if;
  if v_r.arretee_le is null then
    update public.tresorerie_repetitions set arretee_le = clock_timestamp() where id = p_id;
    perform public.tresorerie_historiser('arreter_repetition', null, null, v_r.societe_id, null, p_id, jsonb_build_object('arretee', false), jsonb_build_object('arretee', true));
  end if;
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_id, '[]'::jsonb);
end $$;

-- ------------------------------------------------------------------ 5. Les vues de la prévision (security_invoker : la règle d'accès s'applique à celui qui lit)
-- Une ligne par échéance non remplacée d'une ligne non retirée. LE SIGNE s'écrit ICI, une seule fois : facture fournisseur -, avoir fournisseur +, facture client +, avoir client -.
create or replace view public.tresorerie_v_echeances with (security_invoker = true) as
select x.*,
       (x.montant_signe is not null and x.montant_signe < 0) as a_payer,
       (x.date_echeance is not null and x.date_echeance < public.tresorerie_aujourdhui() and not x.est_regle and not x.delegation) as echeance_passee,
       (x.date_echeance is not null and x.date_echeance < public.tresorerie_aujourdhui() and not x.est_regle and not x.delegation
         and x.montant_signe is not null and x.montant_signe < 0) as en_retard,
       (x.date_echeance is null and not x.est_regle and not x.delegation and x.montant_signe is not null and x.montant_signe < 0) as sans_date_a_payer
  from (
    select e.id as echeance_id, e.ligne_id, l.societe_id, l.facture_id, l.origine,
           coalesce(s.nom, f.fournisseur) as nom,
           case when l.societe_id is null then 'fournisseur' else s.sens end as sens,
           case when l.societe_id is null then 'normal' else s.famille end as famille,
           case when l.societe_id is null then false else s.salaires end as salaires,
           coalesce(l.numero, f.numero) as numero,
           coalesce(l.date_piece, f.date_facture) as date_piece,
           coalesce(l.montant_ttc, f.montant_ttc) as montant_piece,
           coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc)) as montant,
           case when l.facture_id is not null then coalesce(f.type_document = 'avoir', false) else l.avoir end as avoir,
           case when coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc)) is null then null
                else coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc))
                     * (case when (case when l.societe_id is null then 'fournisseur' else s.sens end) = 'client' then 1 else -1 end)
                     * (case when (case when l.facture_id is not null then coalesce(f.type_document = 'avoir', false) else l.avoir end) then -1 else 1 end) end as montant_signe,
           e.date_lue, e.date_saisie, coalesce(e.date_saisie, e.date_lue) as date_echeance,
           (coalesce(e.date_saisie, e.date_lue) is null) as sans_date,
           date_trunc('month', coalesce(e.date_saisie, e.date_lue)::timestamp)::date as mois_echeance,
           date_trunc('month', e.regle_le::timestamp)::date as mois_reglement,
           e.regle_le, e.coche_le, e.moyen, (e.regle_le is not null) as est_regle,
           e.delegation, e.delegation_payee_le, (e.regle_le is not null or e.delegation_payee_le is not null) as est_solde,
           l.urgent, l.a_confirmer, e.rang, count(*) over (partition by e.ligne_id) as nb_parts,
           (coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc)) is null) as sans_montant
      from public.tresorerie_echeances e
      join public.tresorerie_lignes l on l.id = e.ligne_id
      left join public.tresorerie_societes s on s.id = l.societe_id
      left join public.factures f on f.id = l.facture_id
     where e.remplacee_le is null and l.archive_le is null
  ) x;

-- Une ligne si l'accès est ouvert (personne listée, à l'écran), aucune sinon. Sans solde saisi, les colonnes qui en dépendent sont nulles (jamais zéro).
create or replace view public.tresorerie_v_prevision with (security_invoker = true) as
with dernier as (
  select s.montant, s.date_solde, s.saisi_le from public.tresorerie_soldes s order by s.ordre desc limit 1
), du_mois as (
  select (date_trunc('month', public.tresorerie_aujourdhui()::timestamp) + interval '1 month - 1 day')::date as fin
), calcul as (
  select d.montant as solde_saisi, d.date_solde, d.saisi_le,
         case when d.saisi_le is null then null
              else coalesce((select sum(-e.montant_signe) from public.tresorerie_v_echeances e where e.coche_le > d.saisi_le and e.montant_signe < 0), 0) end as paye_depuis,
         case when d.saisi_le is null then null
              else coalesce((select sum(e.montant_signe) from public.tresorerie_v_echeances e where e.coche_le > d.saisi_le and e.montant_signe > 0), 0) end as recu_depuis,
         coalesce((select sum(-e.montant_signe) from public.tresorerie_v_echeances e, du_mois m
                    where not e.est_regle and not e.delegation and e.montant_signe < 0 and (e.date_echeance is null or e.date_echeance <= m.fin)), 0) as a_payer_fin_mois,
         (select count(*) from public.tresorerie_v_echeances e where e.sans_date_a_payer) as nb_sans_date,
         coalesce((select sum(e.montant_signe) from public.tresorerie_v_echeances e, du_mois m
                    where not e.est_regle and not e.delegation and e.montant_signe > 0 and e.date_echeance is not null and e.date_echeance <= m.fin), 0) as a_recevoir_fin_mois,
         coalesce((select sum(e.montant_signe) from public.tresorerie_v_echeances e
                    where not e.est_regle and not e.delegation and e.montant_signe > 0 and e.date_echeance < public.tresorerie_aujourdhui()), 0) as dont_en_retard
    from (select 1) un left join dernier d on true
)
select c.solde_saisi, c.date_solde, c.saisi_le, c.paye_depuis, c.recu_depuis,
       case when c.saisi_le is null then null else c.solde_saisi - c.paye_depuis + c.recu_depuis end as solde_calcule,
       c.a_payer_fin_mois, c.nb_sans_date, c.a_recevoir_fin_mois, c.dont_en_retard,
       case when c.saisi_le is null then null else c.solde_saisi - c.paye_depuis + c.recu_depuis - c.a_payer_fin_mois + c.a_recevoir_fin_mois end as va_rester
  from calcul c
 where public.tresorerie_acces_ouvert();

-- La semaine en cours (lundi à dimanche, Paris) et les 4 suivantes, cumul du solde. La semaine en cours reçoit les retards et les « à payer » sans date.
-- Aucune ligne tant qu'aucun solde n'est saisi.
create or replace view public.tresorerie_v_semaines with (security_invoker = true) as
with p as (
  select pr.solde_calcule, date_trunc('week', public.tresorerie_aujourdhui()::timestamp)::date as lundi
    from public.tresorerie_v_prevision pr where pr.solde_calcule is not null
), sem as (
  select n.n as rang_semaine, (p.lundi + n.n * 7) as debut, (p.lundi + n.n * 7 + 6) as fin, p.solde_calcule
    from p cross join generate_series(0, 4) as n(n)
), flux as (
  select s.rang_semaine, s.debut, s.fin, s.solde_calcule,
         coalesce((select sum(-e.montant_signe) from public.tresorerie_v_echeances e
                    where not e.est_regle and not e.delegation and e.montant_signe < 0
                      and (case when s.rang_semaine = 0 then (e.date_echeance is null or e.date_echeance <= s.fin)
                                else e.date_echeance between s.debut and s.fin end)), 0) as a_payer,
         coalesce((select sum(e.montant_signe) from public.tresorerie_v_echeances e
                    where not e.est_regle and not e.delegation and e.montant_signe > 0 and e.date_echeance is not null
                      and (case when s.rang_semaine = 0 then e.date_echeance <= s.fin else e.date_echeance between s.debut and s.fin end)), 0) as a_recevoir
    from sem s
)
select f.rang_semaine, f.debut, f.fin, f.a_payer, f.a_recevoir,
       f.solde_calcule + sum(f.a_recevoir - f.a_payer) over (order by f.rang_semaine) as solde_fin
  from flux f;

-- ------------------------------------------------------------------ 6. Droits (posés un par un ; 007 redonne tout à chaque rejeu : après un rejeu de 007, rejouer 082 les retire de nouveau)
do $$
declare t text; f text; r text; v_donnees text[] := array['tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances'];
        v_ajout text[] := array['tresorerie_soldes', 'tresorerie_historique'];
        v_vues text[] := array['tresorerie_v_echeances', 'tresorerie_v_prevision', 'tresorerie_v_semaines'];
        v_roles text[] := array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'];
begin
  foreach t in array array['tresorerie_acces'] || v_donnees || v_ajout || v_vues loop
    execute format('revoke all on public.%I from public', t);
    foreach r in array array['porte'] || v_roles loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on public.%I from %I', t, r); end if;
    end loop;
  end loop;
  grant select on public.tresorerie_acces to porte;
  foreach t in array v_donnees loop execute format('grant select, insert, update on public.%I to porte', t); end loop;
  foreach t in array v_ajout loop execute format('grant select, insert on public.%I to porte', t); end loop;
  foreach t in array v_vues loop execute format('grant select on public.%I to porte', t); end loop;
  -- Les fonctions : « execute » à porte seulement.
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%' loop
    execute format('revoke all on function %s from public', f);
    foreach r in array v_roles || array['porte'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function %s from %I', f, r); end if;
    end loop;
    execute format('grant execute on function %s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 7. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('tresorerie_acces', 'source', null, null, false,
   'La liste des personnes qui voient la trésorerie (adresses e-mail). Écrite par le propriétaire de la base seul ; liste vide = personne ne voit rien.',
   'Une personne par ligne, sans clé naturelle déclarée (l''adresse est unique par espace, sans la casse) ; écrite à l''installation seulement.'),
  ('tresorerie_societes', 'source', null, null, false,
   'Les sociétés de la trésorerie (clients et fournisseurs), un simple nom avec, si besoin, un lien vers un fournisseur des Achats. Écrites par les boutons du module seulement.',
   'Le nom d''une société est unique par espace (sans la casse), sans clé naturelle déclarée ; écrite par les fonctions du module.'),
  ('tresorerie_lignes', 'source', null, null, false,
   'Les pièces de la trésorerie : une facture ou un avoir saisi, ou une facture des Achats (qui n''en recopie ni le numéro, ni la date, ni le montant). Retirée = archivée avec sa raison.',
   'Une pièce par ligne, sans clé naturelle (une même société peut avoir deux pièces au même numéro, un avertissement le signale) ; une facture des Achats a au plus une ligne.'),
  ('tresorerie_echeances', 'source', null, null, false,
   'Ce qui se paie ou s''encaisse : une ou plusieurs échéances par ligne, avec la date lue sur la facture (jamais écrasée) et la date saisie à côté ; réglée, en délégation ou remplacée.',
   'Une échéance par ligne et par rang, sans clé naturelle déclarée ; écrite par les fonctions du module.'),
  ('tresorerie_soldes', 'source', null, null, false,
   'Les soldes saisis (le montant sur le compte à une date). Ajout seul : chaque saisie reste.',
   'Ajout seul : aucune ligne ne se modifie ; le dernier solde se lit par son ordre.'),
  ('tresorerie_repetitions', 'source', null, null, false,
   'Les dépenses qui reviennent (mois, trimestre, année) d''une société. La création automatique des lignes viendra plus tard.',
   'Une répétition par ligne, sans clé naturelle ; écrite par les fonctions du module.'),
  ('tresorerie_historique', 'source', null, null, false,
   'L''historique du module : qui a changé quoi, quand et par où, avec l''avant et l''après. Ajout seul. Remplace le journal automatique (qui est lisible par n8n).',
   'Ajout seul : aucune ligne ne se modifie ; l''ordre des lignes est celui des changements.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_liste_tables_journal();
select public.poser_par_ou(t) from unnest(array['tresorerie_acces', 'tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances',
                                                'tresorerie_soldes', 'tresorerie_historique']) t;
select public.poser_id_fige(t) from unnest(array['tresorerie_acces', 'tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances',
                                                 'tresorerie_soldes', 'tresorerie_historique']) t;

-- Les droits d'abord (remplir_mode_emploi lit ceux de la porte pour décider « modifiable »), puis toutes les colonnes hors socle passent à « non » : rien ne se saisit
-- dans une table, tout passe par une fenêtre (les fonctions ci-dessus).
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'La trésorerie se saisit par ses fenêtres, pas dans un tableau de données.'
 where objet like 'tresorerie\_%';
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'La trésorerie se modifie par ses fenêtres, jamais directement dans la base.'
 where objet like 'tresorerie\_%' and modifiable <> 'non';
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
