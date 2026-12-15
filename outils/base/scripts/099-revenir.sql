-- 099 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable.
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : il repose les deux règles de sécurité par ligne de 084 (§3), mot pour mot, SANS le robot de copie : le robot ne lit plus l'historique ni les dépenses qui
-- reviennent (la sauvegarde complète est alors refusée par le serveur avec « sauvegarde_pas_installee » ; le bouton « Excel » du tableau marche toujours). Pour tout remettre : migrations/099_tresorerie_sauvegarde.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$
begin
  perform set_config('lock_timeout', '5s', true);
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_repetitions;
  create policy tresorerie_acces_ouvert on public.tresorerie_repetitions as restrictive for all to public
    using (public.tresorerie_acces_ouvert()) with check (public.tresorerie_acces_ouvert());
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_historique;
  create policy tresorerie_acces_ouvert on public.tresorerie_historique as restrictive for all to public
    using (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and ligne_id is not null
           and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine in ('achats', 'repetition'))))
    with check (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and ligne_id is not null
           and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine in ('achats', 'repetition'))));
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
