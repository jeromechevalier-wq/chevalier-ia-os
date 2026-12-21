-- 133 : le cadre du NUMÉRO DE LA FACTURE (20/12/2026 ; décision du propriétaire : « toujours, quelle que soit l'étape, on surligne le numéro de la facture »).
-- PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, avec l'accord du propriétaire : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après identiques,
-- dans chaque espace qui a le module Achats. Prérequis : 127 (la table `factures_reperes` et sa liste fermée). Elle ne dépend d'aucune autre migration.
-- ORDRE : 133 (et 134, installée avec elle) AVANT la mise en ligne des fonctions. Le code marche pourtant SANS elle : avant d'écrire, il demande à la base si la nature « facture » est dans la liste ; absente = les cadres
-- habituels seulement (lignes, bons, chantiers), aucune erreur. Sans 133, aucun numéro de facture n'est entouré.
-- Absent chez les clients de la plateforme (pas de base de données) : même ligne de .github/A-FAIRE.md que 127.
--
-- Ce que fait ce fichier, et RIEN d'autre (aucune table, colonne, contrainte, donnée, ligne de registre ni de mode d'emploi) :
--   1. la liste fermée `liste_factures_natures_reperes()` est refaite par « create or replace » avec UNE valeur de plus : « facture » (les trois d'avant gardées). La contrainte
--      `factures_reperes_nature_liste` (127) APPELLE la fonction : elle accepte la nature neuve sans être touchée ; `factures_noter_reperes` (127) aussi, sans être refaite.
--   2. les droits d'exécution de la liste sont redonnés comme en 127 (porte, robot_reflets, robot_lecture) ;
--   3. filet de rejeu (voir plus bas) : la contrainte est revalidée si un rejeu de 127 l'a laissée « non validée ».
-- Le cadre « facture » est rattaché à la PREMIÈRE ligne lue active de la facture (comme « bl » et « chantier » le sont à la première ligne du bon) : la table ne change pas (un seul cadre actif
-- par ligne lue et par nature, donc un seul par facture). Le mode d'emploi ne liste pas les natures (elles vivent dans cette fonction) : rien à y changer.
-- PIÈGE DU REJEU : 127 rejouée SEULE remet la liste à trois valeurs. Aucun repère n'est jamais retiré (la contrainte reposée par 127 ne vaut alors que pour les nouvelles lignes), mais le cadre du
-- numéro n'est plus accepté tant que 133 n'est pas rejouée : APRÈS TOUT REJEU DE 127, REJOUER 133 ET 134 (134 refait la garde de 127 ; règle générale : tout rejeu va jusqu'à la DERNIÈRE migration).
-- REJEU : rejouable autant de fois qu'on veut (create or replace, droits recalculés, validation seulement si elle manque).
-- Retour arrière : rejouer 127 seule (la liste revient à trois valeurs ; les cadres « facture » déjà rangés restent, sans effet pour un code qui ne les lit pas).
-- Prouvée par le test 133_reperes_numero_facture.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.factures_reperes') is null or to_regprocedure('public.liste_factures_natures_reperes()') is null then
    raise exception '133 demande la migration 127 (table factures_reperes et sa liste fermée)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La liste fermée : une valeur de plus
create or replace function public.liste_factures_natures_reperes() returns text[] language sql immutable parallel safe as $$ select array['bl', 'chantier', 'facture', 'ligne']::text[] $$;

-- ------------------------------------------------------------------ 2. Droits (comme 127 : la contrainte appelle la liste à chaque insertion)
revoke all on function public.liste_factures_natures_reperes() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.liste_factures_natures_reperes() to porte, robot_reflets, robot_lecture;

-- ------------------------------------------------------------------ 3. Filet de rejeu : 127 rejouée avec des cadres « facture » déjà rangés laisse la contrainte « non validée »
do $$ begin
  if exists (select 1 from pg_constraint where conrelid = 'public.factures_reperes'::regclass and conname = 'factures_reperes_nature_liste' and not convalidated) then
    alter table public.factures_reperes validate constraint factures_reperes_nature_liste;
  end if;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
