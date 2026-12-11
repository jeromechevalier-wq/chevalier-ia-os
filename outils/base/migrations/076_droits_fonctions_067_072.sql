-- 076 : les droits de quatre fonctions de 069, 070 et 071, les mêmes après un seul passage et après un rejeu (11/12/2026).
-- PAS ENCORE INSTALLÉE. Installation : demande 069, 070 et 071, avec l'accord du propriétaire, une sauvegarde avant et une répétition à blanc.
-- Ne dépend ni de 073, ni de 074, ni de 075.
--
-- Le défaut : 007 donne à porte, robot_reflets et indicateurs le droit de lancer TOUTES les fonctions qui existent quand elle passe. 069, 070 et 071
-- retirent seulement le droit de « public » puis le donnent à un seul rôle. Après un seul passage, les autres rôles n'ont donc rien ; après un rejeu,
-- 007 le leur donne. Les essais tester-renommage.mjs (A2, A5.3) et tester-espace-partout.mjs (E7, E12) le voyaient.
--
-- La correction : retirer ces droits en trop, donc garder ce que chaque migration voulait.
--   * courrier_adresse(text), courrier_tri_automatique() : porte seulement (071) ;
--   * lecture_plusieurs_documents() (069), relecture_factures() (070) : robot_lecture seulement. Le serveur ne les lance pas : il regarde si elles existent.
-- Aucune ligne de données n'est touchée ; sur une base installée une seule fois, rien ne change. Rejouable. APRÈS un rejeu de 007 : rejouer ce fichier.

do $$ begin
  if to_regprocedure('public.courrier_adresse(text)') is null or to_regprocedure('public.courrier_tri_automatique()') is null
     or to_regprocedure('public.lecture_plusieurs_documents()') is null or to_regprocedure('public.relecture_factures()') is null then
    raise exception '076 demande les migrations 069, 070 et 071';
  end if;
end $$;

revoke all on function public.courrier_adresse(text) from public, robot_reflets, indicateurs;
revoke all on function public.courrier_tri_automatique() from public, robot_reflets, indicateurs;
revoke all on function public.lecture_plusieurs_documents() from public, porte, robot_reflets, indicateurs;
revoke all on function public.relecture_factures() from public, porte, robot_reflets, indicateurs;
