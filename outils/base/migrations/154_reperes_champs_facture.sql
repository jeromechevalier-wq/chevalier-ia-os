-- 154 : les cadres de la DATE et des TOTAUX de la facture (CAD, 22/12/2026 ; demandé par le propriétaire : « date et totaux (HT, TVA, TTC) auront un cadre jaune au clic, comme le numéro »).
-- PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, avec l'accord du propriétaire : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après identiques,
-- dans chaque espace qui a le module Achats. Prérequis : 127 (la table `factures_reperes` et sa liste fermée), 133 (la nature « facture ») et 153 (la nature « bon_entier »), gardées ici.
-- ORDRE : 154 AVANT la mise en ligne des fonctions. Le code marche pourtant SANS elle : avant d'écrire, il lit la liste des natures de la base et retire toute nature qu'elle ne connaît pas ;
-- sans 154, aucun cadre de date ni de total n'est rangé, les autres le sont comme avant, aucune erreur.
-- Absent chez les clients de la plateforme (pas de base de données) : même ligne de .github/A-FAIRE.md que 127, 133 et 153.
--
-- Ce que fait ce fichier, et RIEN d'autre (aucune table, colonne, contrainte, index, donnée, ligne de registre ni de mode d'emploi) :
--   1. la liste fermée `liste_factures_natures_reperes()` est refaite par « create or replace » avec QUATRE valeurs de plus : « date », « total_ht », « total_tva », « total_ttc » (les cinq
--      d'avant gardées : bl, bon_entier, chantier, facture, ligne). La contrainte `factures_reperes_nature_liste` (127) et `factures_noter_reperes` (127) APPELLENT la fonction : elles
--      acceptent les natures neuves sans être touchées.
--   2. les droits d'exécution de la liste sont redonnés comme en 127, 133 et 153 (porte, robot_reflets, robot_lecture) ; rien pour indicateurs ni robot_courrier ;
--   3. filet de rejeu : la contrainte est revalidée si un rejeu de 127 l'a laissée « non validée ».
-- Ces quatre cadres sont rattachés, comme celui du numéro (« facture »), à la PREMIÈRE ligne lue de la facture (l'index unique `factures_reperes_un` (127) : un seul cadre actif par ligne lue et
-- par nature ; il n'est pas changé).
-- PIÈGE DU REJEU : 127, 133 OU 153 rejouée retire les natures de 154 de la liste (127 la remet à trois valeurs, 133 à quatre, 153 à cinq). Aucun repère n'est jamais retiré, mais les cadres de
-- date et de totaux ne sont plus acceptés tant que 154 n'est pas rejouée : APRÈS TOUT REJEU DE 127, 133 OU 153, REJOUER 154 (règle générale : tout rejeu va jusqu'à la DERNIÈRE migration).
-- APRÈS UN REJEU DE 127 SUR UNE BASE QUI A DES CADRES DE DATE OU DE TOTAUX : JOUER 154 DIRECTEMENT, NI 133 NI 153 (elles revalideraient la contrainte avec leur liste plus courte et
-- s'arrêteraient sur ces cadres ; 154 la revalide avec la liste à neuf valeurs). Prouvé par le cas 154.6.
-- REJEU : rejouable autant de fois qu'on veut (create or replace, droits recalculés, validation seulement si elle manque).
-- Retour arrière : rejouer 153 seule (la liste revient à cinq valeurs ; les cadres de date et de totaux déjà rangés restent, sans effet pour un code qui ne les lit pas).
-- Prouvée par le test 154_reperes_champs_facture.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.factures_reperes') is null or to_regprocedure('public.liste_factures_natures_reperes()') is null then
    raise exception '154 demande la migration 127 (table factures_reperes et sa liste fermée)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La liste fermée : quatre valeurs de plus (les cinq d'avant gardées)
create or replace function public.liste_factures_natures_reperes() returns text[] language sql immutable parallel safe as $$ select array['bl', 'bon_entier', 'chantier', 'date', 'facture', 'ligne', 'total_ht', 'total_ttc', 'total_tva']::text[] $$;

-- ------------------------------------------------------------------ 2. Droits (comme 127, 133 et 153 : la contrainte appelle la liste à chaque insertion)
revoke all on function public.liste_factures_natures_reperes() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.liste_factures_natures_reperes() to porte, robot_reflets, robot_lecture;

-- ------------------------------------------------------------------ 3. Filet de rejeu : 127 rejouée avec des cadres déjà rangés laisse la contrainte « non validée »
do $$ begin
  if exists (select 1 from pg_constraint where conrelid = 'public.factures_reperes'::regclass and conname = 'factures_reperes_nature_liste' and not convalidated) then
    alter table public.factures_reperes validate constraint factures_reperes_nature_liste;
  end if;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
