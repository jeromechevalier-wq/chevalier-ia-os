-- Retour arrière de 249 : les envois partent de nouveau sans tâche. Les colonnes et ce qu'elles contiennent restent (rien n'est effacé).
drop trigger if exists ac_envois_part_tache on public.envois_tiers_parts;
drop function if exists public.envois_part_tache();
drop function if exists public.envois_tache_de(uuid, uuid, uuid);
