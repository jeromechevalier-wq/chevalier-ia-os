-- 241 : la sauvegarde du client lit la vue des factures (spec « sauvegardes et restauration », PR C1 : « Factures.xlsx »). Après 074, 207 et 240.
-- 240 ouvre les tables ; la vue `v_factures_detail` appelle en plus deux fonctions fermées au public : sans ces deux droits, « permission denied »
-- et la sauvegarde échoue. Les deux lisent avec les droits de l'appelant (pas de « security definer ») : la sécurité par ligne s'applique.
-- Aucune table, aucune donnée touchée. Rejouable. APRÈS 240-revenir puis 240 : rejouer 241. Retour arrière : scripts/240-revenir.sql (il retire tous les droits du rôle).

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'robot_sauvegarde') then
    raise exception '241 : le rôle robot_sauvegarde manque (installer 240 d''abord)';
  end if;
end $$;

grant execute on function public.corrections_entete_dernieres(uuid), public.rentabilite_mode_au(date) to robot_sauvegarde;
