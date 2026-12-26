-- Retour arrière de 214 (pas une migration) : porte ne voit plus rien des visites. Les tables, les lignes, les fonctions et le cadenas restent : rien n'est effacé.
revoke all on public.crmsql_affaires, public.visites, public.visites_elements, public.v_visites, public.v_visites_demandes from porte;
do $$
declare f text;
begin
  foreach f in array array['visite_envoyer(uuid, text, uuid, uuid, text, uuid, text, text, numeric, numeric, text, text, integer, text)',
                           'visite_corriger_texte(uuid, text, text)', 'visite_retirer_element(uuid, text)', 'visite_marquer_relue(uuid, boolean, text)',
                           'visite_modifier_demande(uuid, text, text, text)', 'visite_changer_demande(uuid, text, uuid, uuid, text, text)'] loop
    execute format('revoke all on function public.%s from porte', f);
  end loop;
end $$;
