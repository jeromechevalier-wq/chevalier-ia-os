-- 182 : RETOUR ARRIÈRE (pas une migration ; joué par le test 182). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec une sauvegarde avant. Rejouable.
-- Remet la fonction de 136 mot pour mot, puis retire celle de 182. Aucune ligne touchée. À jouer AVANT 136-revenir.sql.
create or replace function public.nom_chantier_est_depot(p_cle text) returns boolean
language sql immutable parallel safe
set search_path = public, pg_temp as $$
  select coalesce(p_cle ~ '^((au|le|du|notre) )?depots?( |$)', false)
$$;
comment on function public.nom_chantier_est_depot(text) is null;
drop function if exists public.nom_chantier_est_personne(text);
