-- Retour arrière de 218 (pas une migration) : l'assistant ne voit et n'écrit plus rien des visites (retour à la règle de 214, écran seul). La colonne texte_origine et son déclencheur
-- restent : rien n'est effacé.
do $$
declare t text;
begin
  foreach t in array array['crmsql_affaires', 'visites', 'visites_elements'] loop
    execute format('drop policy if exists visites_voies on public.%I', t);
    execute format($p$create policy visites_voies on public.%I as restrictive for all to public
      using (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'ecran')
      with check (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'ecran')$p$, t);
  end loop;
end $$;
