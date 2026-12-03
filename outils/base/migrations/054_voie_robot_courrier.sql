-- 054 : la voie du robot « courrier » et son socle (module Courrier V1, PR 1 ; spec Courrier v12.3, §2.4 « Comment il parle à la base » et « Badge », §3).
-- PLAN : pas encore appliquée. À installer APRÈS 053 (note de suivi ; se prévenir avant chaque installation), avec l'accord de Jérôme.
--
-- Le robot « courrier » (PR 5) lira les boîtes de l'assistant chez Google et déposera les e-mails reçus. Il ouvre la base DANS SON PROCESSUS
-- (creerAccesBase de functions/src/base/porte-base.js, voie robot_courrier), jamais par une entrée HTTP. Ce fichier ne crée AUCUNE table :
-- les tables de Courrier arrivent avec la PR 2 (055), avec leurs propres droits pour ce rôle.
--
-- Ce que fait ce fichier :
--   1. « par où » : est_par_ou_valide() accepte aussi « robot:courrier » (la voie du robot, écrite par la porte d'après la voie, jamais lue dans une requête).
--   2. « qui » : acteurs_sans_personne() contient aussi « robot:courrier » (le robot n'est pas une personne : il ne DÉCIDE jamais, est_personne_valide()
--      reste « un e-mail seulement »). qui_verifie() et journal_qui_verifie() (023) prennent la personne de la requête : « robot:courrier » passe la liste.
--   3. Les contraintes de liste fermée « …_liste » (dont …_par_ou_liste, …_cree_par_liste, …_modifie_par_liste et journal_modifications_qui_liste) sont
--      REVALIDÉES sur toutes les tables. Pourquoi : 009 remet l'ANCIENNE liste à chaque rejeu complet, puis repose ces contraintes « not valid » et ne les valide
--      que si les lignes déjà là la respectent. Sur une base qui a déjà des lignes « robot:courrier », elles resteraient « non validées » après le rejeu ;
--      054, jouée après 009, élargit la liste puis les valide (une ligne qui ne la respecte toujours pas laisse un simple avis, comme 009). Aucune expression
--      de contrainte n'est changée ici (seulement « validate constraint »).
--   4. Le rôle Postgres robot_courrier (sans connexion, sans BYPASSRLS, ni superutilisateur) et ses SEULS droits en 054 :
--        - l'usage du schéma public ;
--        - l'exécution des fonctions du socle qu'il traverse en écrivant une ligne (espace et personne de la requête, « par où », listes fermées du socle,
--          déclencheurs communs : qui et quand, pas de suppression, ajout seul, journal automatique, identifiant figé, qui vérifié) ;
--        - l'AJOUT dans journal_modifications (le journal automatique zz_socle_journal écrit avec les droits de l'appelant : aucune fonction SECURITY DEFINER).
--      Rien d'autre : aucune table d'Achats, aucune vue, aucune fonction métier. Les droits sur les tables de Courrier viennent avec 055 et 056.
--
-- GESTE HORS MIGRATION (compte propriétaire, une fois par base, avec l'accord de Jérôme) : donner le rôle au compte de connexion de la base, comme les trois
-- rôles existants (ex. « grant robot_courrier to <compte de connexion> ; »). Sans lui, « set local role robot_courrier » est refusé : le robot (PR 5) ne
-- peut pas écrire ; rien d'autre ne change.
--
-- REJEU : tout rejeu va jusqu'à la DERNIÈRE migration (REGLES.md). Sur une base qui a déjà des lignes « robot:courrier », le rejeu complet se joue SANS la
-- variable email_jerome (010 ne réécrit alors rien) : avec elle, 010, jouée entre 009 (ancienne liste) et 054, prendrait « robot:courrier » pour un texte
-- hors liste et le réécrirait en « n8n » (voir REGLES.md, ligne de 054, et le test 56).
-- Rejouable. Ne réécrit aucune ligne. Prouvée par les tests 55_voie_robot_courrier.sql et 56_rejeu_robot_courrier.sql (et tester-porte.mjs).
-- Retour arrière : aucun script (rien n'est écrit dans les tables) ; revenir = rejouer les migrations jusqu'à la précédente (009 remet les anciennes
-- listes) ; le rôle reste, sans aucun droit utile une fois les listes revenues. Une base qui a déjà des lignes « robot:courrier » ne revient pas en arrière.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.est_par_ou_valide(text)') is null or to_regprocedure('public.acteurs_sans_personne()') is null
     or to_regprocedure('public.par_ou_courant()') is null or to_regprocedure('public.socle_id_fige()') is null
     or to_regprocedure('public.qui_verifie()') is null or to_regprocedure('public.preparer_espaces()') is null then
    raise exception '054 demande les migrations 009, 012, 013, 023 et 050';
  end if;
end $$;

-- Garde-fou (relecture Fable de la PR 1) : rejeu complet joué AVEC la variable email_jerome refusé dès que le rôle robot_courrier existe (donc 054 déjà
-- installée : il peut y avoir des lignes « robot:courrier »). 010 laisse la variable de séance nettoyage.email_jerome posée ; jouée entre 009 (ancienne liste)
-- et 054, elle aurait réécrit ces lignes en « n8n ». Le rejeu se joue en UNE transaction (REGLES.md) : ce refus annule tout. Première installation (rôle absent)
-- ou rejeu sans l'e-mail : rien n'est bloqué.
do $$ begin
  if coalesce(current_setting('nettoyage.email_jerome', true), '') <> '' and exists (select 1 from pg_roles where rolname = 'robot_courrier') then
    raise exception '054 : rejeu avec la variable email_jerome refusé (010 aurait réécrit les lignes robot:courrier) : rejouer SANS email_jerome'
      using errcode = 'P0001', detail = 'rejeu_avec_email_interdit';
  end if;
end $$;

-- ------------------------------------------------------------------ 1 et 2. Les deux listes, élargies (même nom, mêmes arguments, toujours immuables)
-- « qui » : les acteurs qui ne sont pas des personnes. Texte de 009, plus « robot:courrier ».
create or replace function public.acteurs_sans_personne() returns text[]
language sql immutable parallel safe as $$ select array['n8n', 'migration', 'base', 'robot:courrier']::text[] $$;

-- « par où » : grammaire fermée de 009, plus « robot:courrier » (une seule valeur, sans détail : rien ne vient de la requête).
--   ecran | migration | base | assistant | assistant:claude | assistant:chatgpt | n8n | n8n:<workflow> | n8n:<workflow>#<n° d'exécution> | robot:courrier
create or replace function public.est_par_ou_valide(p text) returns boolean
language sql immutable parallel safe as
$$ select p is not null and p ~ '^(ecran|migration|base|assistant(:(claude|chatgpt))?|n8n(:[A-Za-z0-9_-]{1,80}(#[0-9]{1,20})?)?|robot:courrier)$' $$;

-- ------------------------------------------------------------------ 3. Revalider les contraintes de liste fermée (toutes les tables)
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
      raise notice '054 : liste fermée % (%) : des lignes déjà là ne la respectent pas ; elle vaut pour les nouvelles lignes.', r.nom, r.t;
    end;
  end loop;
  if v_n > 0 then raise notice '054 : % contrainte(s) de liste fermée revalidée(s).', v_n; end if;
end $$;

-- ------------------------------------------------------------------ 4. Le rôle du robot « courrier » et ses droits (rien d'autre)
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'robot_courrier') then
    create role robot_courrier nologin nobypassrls nosuperuser nocreatedb nocreaterole;
  end if;
end $$;

grant usage on schema public to robot_courrier;

-- Les fonctions du socle qu'une écriture traverse (relevé dans 001, 009, 012, 013 et 023) : valeurs par défaut et sécurité par ligne (espace et personne),
-- déclencheurs communs, listes fermées vérifiées par les contraintes (la base vérifie le droit d'exécuter de celui qui écrit).
do $$
declare f text;
begin
  foreach f in array array[
      'espace_courant()', 'utilisateur_courant()', 'espace_obligatoire()', 'utilisateur_obligatoire()',
      'socle_qui_et_quand()', 'socle_pas_de_suppression()', 'ajout_seul()', 'socle_journal()', 'journal_modifications_avant()',
      'est_email(text)', 'acteurs_sans_personne()', 'est_qui_valide(text)', 'est_par_ou_valide(text)', 'liste_actions_journal()',
      'par_ou_courant()', 'socle_par_ou()', 'socle_id_fige()', 'journal_qui_verifie()', 'qui_verifie()'] loop
    execute format('grant execute on function public.%s to robot_courrier', f);
  end loop;
end $$;

-- Le journal automatique : ajout seul (jamais la lecture, la modification ni la suppression).
grant insert on public.journal_modifications to robot_courrier;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
