-- 099 : Trésorerie, T1a : la SAUVEGARDE COMPLÈTE (le fichier Excel qui contient TOUT : tableau, Prévision, lignes retirées, historique, sociétés, dépenses qui reviennent, soldes saisis).
-- PAS ENCORE INSTALLÉE. Installation : avec l'accord du propriétaire, base d'essai d'abord, une sauvegarde avant et une répétition à blanc ; l'espace concerné prévenu.
-- Prérequis : 085 (la porte du robot de copie, tresorerie_acces_copie()) : SANS 085, LA MIGRATION S'ARRÊTE AVEC UNE ERREUR CLAIRE et ne change rien.
-- À REJOUER APRÈS UN REJEU DE 082, 083 OU 084 : dans l'ordre, 084 PUIS 085 PUIS 099 (084 repose les règles des six tables sans le robot de copie, 085 rend les quatre tables du fichier, 099
-- les deux dernières ; sans cela la sauvegarde lirait 0 ligne sans erreur : le serveur compte les SIX règles avec le robot avant de lire et refuse avec « sauvegarde_pas_installee »).
-- Tout rejeu complet va jusqu'à la DERNIÈRE migration.
--
-- Ce que fait ce fichier (et RIEN d'autre) :
--   La règle de LECTURE (using) de tresorerie_historique et de tresorerie_repetitions s'élargit au robot de copie (tresorerie_acces_copie(), migration 085) : il les LIT, dans SON espace
--   seulement (la règle « espace courant » du socle reste). Les clauses de 084 (§3) sont recopiées MOT POUR MOT ; seul « or public.tresorerie_acces_copie() » est ajouté au using. La règle
--   d'ÉCRITURE (with check) reste exactement celle de 084 : le robot n'écrit RIEN. Aucun droit nouveau (porte a déjà select), aucune suppression accordée.
--
-- Retour arrière : scripts/099-revenir.sql (repose les deux règles de 084, sans le robot ; rien n'est effacé). Prouvée par le test 99_tresorerie_sauvegarde.sql (et 85_tresorerie_copie.sql).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

-- Le prérequis ET les deux règles dans UN seul bloc : sans 085, le bloc s'arrête AVANT de toucher aux règles (rien n'est changé).
do $$
begin
  perform set_config('lock_timeout', '5s', true);
  if to_regprocedure('public.tresorerie_acces_copie()') is null or to_regclass('public.tresorerie_copies') is null then
    raise exception '099 demande la migration 085 (la porte du robot de copie de la trésorerie) : installe 085 d''abord';
  end if;
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_repetitions;
  create policy tresorerie_acces_ouvert on public.tresorerie_repetitions as restrictive for all to public
    using (public.tresorerie_acces_ouvert() or public.tresorerie_acces_copie()) with check (public.tresorerie_acces_ouvert());
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_historique;
  create policy tresorerie_acces_ouvert on public.tresorerie_historique as restrictive for all to public
    using (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and ligne_id is not null
           and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine in ('achats', 'repetition'))) or public.tresorerie_acces_copie())
    with check (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and ligne_id is not null
           and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine in ('achats', 'repetition'))));
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
