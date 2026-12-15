-- 088 : le RÉGLAGE DE L'IA, commun à tous les modules de la base d'un espace (moteur de règles « étoile IA », PR R0 ; aucun écran, aucun remplissage, aucune validation automatique).
-- PLAN : pas encore appliquée. À installer APRÈS 085 (elle reprend la dernière définition des listes fermées « qui » et « par où », qui contient robot:copie), avec l'accord de Jérôme
-- (sauvegarde avant, répétition à blanc, base d'essai puis base de production, chaque espace). Aucune ligne existante n'est lue ni réécrite ; aucune autre table n'est touchée.
--
-- Ce que fait ce fichier :
--   1. Un acteur de plus, « robot:regles » : ajouté aux listes fermées « qui » (acteurs_sans_personne) et « par où » (est_par_ou_valide), SANS rien retirer (robot:courrier, robot:lecture,
--      robot:routine et robot:copie restent) ; les contraintes de liste fermée (%_liste) sont REVALIDÉES comme le fait 085. SANS rôle Postgres propre : la voie du serveur utilise le rôle `porte`
--      (modèle de la voie `routine`, 083). En R0, cet acteur n'écrit RIEN : aucune table ne lui est ouverte ; le déclencheur de reglages_ia lui refuse même l'écriture.
--   2. Une table, `reglages_ia` (hors de tout module), en AJOUT SEUL PUR : un réglage par fournisseur et par case (module, case_code, cible_type, cible_cle) ; le mode est `auto` (l'IA valide seule),
--      `manuel` (une personne valide ce que l'IA propose) ou `sans_ia` (l'IA n'est pas utilisée). Le réglage COURANT d'une clé est la ligne d'`ordre` le plus grand ; l'ancien reste au journal ;
--      aucune unicité sur le réglage courant. `cible_cle` est un texte borné, jamais une clé étrangère (le service vérifie que la cible existe). Sans ligne : `manuel` (décidé par le service).
--   3. Les cadenas en base : seules les voies `ecran` (une personne) et `assistant*` peuvent ajouter une ligne ; n8n, le robot de courrier, de lecture, de copie, la routine et robot:regles : jamais ;
--      un réglage `auto` ne s'écrit que par l'écran (jamais par un assistant).
--   4. Les droits : `porte` lit et AJOUTE (jamais de modification ni de suppression) ; `robot_reflets` (n8n), `indicateurs` et les robots du Courrier : AUCUN droit.
-- Table neuve : TOUS les gestes (poser_socle, registre, listes du socle, liste des tables du journal sous verrou, par où, identifiant figé, déclencheur ajout_seul, droits, mode d'emploi).
-- Rejouable. Retour arrière : scripts/088-revenir.sql (aucune ligne n'est effacée).
-- ATTENTION APRÈS UN REJEU DE 009, 054, 058, 083 OU 085 : chacune redéfinit les listes fermées « qui » et « par où » SANS robot:regles ; rejouer 088 ensuite (sinon les écritures du futur robot seraient refusées).
-- ATTENTION APRÈS UN REJEU DE 007 : elle redonne des droits aux rôles de n8n et des indicateurs sur toutes les tables ; rejouer 088 ensuite (ses « revoke » les retirent), puis vérifier.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.tresorerie_copies') is null or not ('robot:copie' = any (public.acteurs_sans_personne()))
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '088 demande la migration 085 (liste fermée avec robot:copie) et les rôles robot_courrier (054) et robot_lecture (058)';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. L'acteur robot:regles (dernière définition : 085, plus robot:regles)
create or replace function public.acteurs_sans_personne() returns text[]
language sql immutable parallel safe as $$ select array['n8n', 'migration', 'base', 'robot:courrier', 'robot:lecture', 'robot:routine', 'robot:copie', 'robot:regles']::text[] $$;

create or replace function public.est_par_ou_valide(p text) returns boolean
language sql immutable parallel safe as
$$ select p is not null and p ~ '^(ecran|migration|base|assistant(:(claude|chatgpt))?|n8n(:[A-Za-z0-9_-]{1,80}(#[0-9]{1,20})?)?|robot:(courrier|lecture|routine|copie|regles))$' $$;

do $$
declare r record; v_n int := 0;
begin
  perform set_config('lock_timeout', '5s', true);
  for r in select c.relname::text as t, k.conname::text as nom
             from pg_constraint k join pg_class c on c.oid = k.conrelid
            where c.relnamespace = 'public'::regnamespace and k.contype = 'c' and k.conname like '%\_liste' and not k.convalidated
            order by 1, 2 loop
    begin
      execute format('alter table public.%I validate constraint %I', r.t, r.nom);
      v_n := v_n + 1;
    exception when check_violation then
      raise notice '088 : liste fermée % (%) : des lignes déjà là ne la respectent pas ; elle vaut pour les nouvelles lignes.', r.nom, r.t;
    end;
  end loop;
  if v_n > 0 then raise notice '088 : % contrainte(s) de liste fermée revalidée(s).', v_n; end if;
end $$;

-- ------------------------------------------------------------------ 2. La table
create table if not exists public.reglages_ia (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                                            -- ordre SÛR : le réglage courant d'une clé est la ligne d'ordre le plus grand
  module text not null,                                                                 -- liste fermée plus bas : achatsfactures
  case_code text not null,                                                              -- liste fermée par module : agence, chantier, bl
  cible_type text not null,                                                             -- liste fermée plus bas : fournisseur
  cible_cle text not null,                                                              -- la clé de la cible (texte borné, JAMAIS une clé étrangère : le service vérifie qu'elle existe)
  mode text not null,                                                                   -- auto | manuel | sans_ia
  lot_id uuid                                                                           -- réservé au passage en bloc futur (nul pour l'instant)
);
select public.poser_socle('reglages_ia');
comment on table public.reglages_ia is 'Le réglage de l''IA par fournisseur et par case (module, case, cible) : auto (l''IA valide seule), manuel (une personne valide ce que l''IA propose) ou sans_ia. Ajout seul : le réglage courant d''une clé est la ligne d''ordre le plus grand ; sans ligne, manuel.';
comment on column public.reglages_ia.ordre is 'Ordre sûr des réglages (identité de la base) : le plus grand ordre d''une clé (espace, module, case, cible) est le réglage courant.';
comment on column public.reglages_ia.module is 'Le module concerné, d''une liste fermée (achatsfactures).';
comment on column public.reglages_ia.case_code is 'La case concernée, d''une liste fermée par module (achatsfactures : agence, chantier, bl).';
comment on column public.reglages_ia.cible_type is 'Le genre de cible, d''une liste fermée (fournisseur).';
comment on column public.reglages_ia.cible_cle is 'La clé de la cible (texte de 1 à 80 caractères, jamais une clé étrangère : le service vérifie que la cible existe).';
comment on column public.reglages_ia.mode is 'auto : l''IA valide seule ; manuel : une personne valide ce que l''IA propose ; sans_ia : l''IA n''est pas utilisée.';
comment on column public.reglages_ia.lot_id is 'Réservé au passage en bloc futur (identifiant d''un lot de réglages) ; nul pour l''instant.';

select public.poser_contrainte_liste('reglages_ia', 'reglages_ia_module_liste', 'module = any (array[''achatsfactures''])');
select public.poser_contrainte_liste('reglages_ia', 'reglages_ia_case_liste', '(module = ''achatsfactures'' and case_code = any (array[''agence'', ''chantier'', ''bl'']))');
select public.poser_contrainte_liste('reglages_ia', 'reglages_ia_cible_type_liste', 'cible_type = any (array[''fournisseur''])');
select public.poser_contrainte_liste('reglages_ia', 'reglages_ia_mode_liste', 'mode = any (array[''auto'', ''manuel'', ''sans_ia''])');
select public.poser_contrainte_liste('reglages_ia', 'reglages_ia_cible_cle_liste', 'char_length(cible_cle) >= 1 and char_length(cible_cle) <= 80 and cible_cle = btrim(cible_cle) and cible_cle !~ ''[[:cntrl:]]''');

-- Requête simple du réglage courant : la dernière ligne de la clé (aucune vue lourde, aucune unicité sur le réglage courant).
create index if not exists reglages_ia_courant_idx on public.reglages_ia (espace_id, module, case_code, cible_type, cible_cle, ordre desc);

drop trigger if exists reglages_ia_ajout_seul on public.reglages_ia;
create trigger reglages_ia_ajout_seul before update on public.reglages_ia for each row execute function public.ajout_seul();

-- Les cadenas : quelle voie peut ajouter une ligne, et jamais « auto » par un assistant. Lu APRÈS le « par où » posé par le socle (par_ou_courant() lit app.par_ou).
create or replace function public.reglages_ia_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_par_ou text := public.par_ou_courant(); v_qui text := public.utilisateur_courant();
begin
  if v_par_ou is null or v_par_ou <> all (array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt']) then
    raise exception 'reglages_ia : ce chemin n''écrit aucun réglage (écran ou assistant seulement)' using errcode = 'P0001', detail = 'reglage_voie_refusee';
  end if;
  if v_par_ou = 'ecran' and not public.est_personne_valide(v_qui) then
    raise exception 'reglages_ia : un réglage fait à l''écran est écrit par une personne' using errcode = 'P0001', detail = 'reglage_personne_obligatoire';
  end if;
  if new.mode = 'auto' and v_par_ou <> 'ecran' then
    raise exception 'reglages_ia : passer en automatique se fait à l''écran, par une personne' using errcode = 'P0001', detail = 'reglage_auto_ecran_seulement';
  end if;
  return new;
end $$;
revoke all on function public.reglages_ia_garde() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
drop trigger if exists ba_reglages_ia_garde on public.reglages_ia;
create trigger ba_reglages_ia_garde before insert on public.reglages_ia for each row execute function public.reglages_ia_garde();

-- ------------------------------------------------------------------ 3. Les droits, rôle par rôle
revoke all on public.reglages_ia from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.reglages_ia to porte;

-- ------------------------------------------------------------------ 4. Le registre
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('reglages_ia', 'source', null, null, false,
   'Le réglage de l''IA par fournisseur et par case (agence, chantier, BL) : l''IA valide seule, une personne valide, ou l''IA n''est pas utilisée. Commun à tous les modules. Ajout seul : le réglage courant est la ligne la plus récente.',
   'Ajout seul : aucune ligne ne se modifie ; plusieurs lignes par clé (module, case, cible) : la plus récente fait foi.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

-- Comme 019, 043, 055 et 056 : PAS de poser_listes_fermees() ; la table reçoit ses listes du socle, son « par où » et son identifiant figé ; la liste des tables du journal est refaite (verrou pris plus haut).
select public.poser_listes_socle('reglages_ia');
select public.poser_liste_tables_journal();
select public.poser_par_ou('reglages_ia');
select public.poser_id_fige('reglages_ia');

select public.remplir_mode_emploi();
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
