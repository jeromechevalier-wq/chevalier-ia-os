-- L'interrupteur « plus de validation » ÉTEINT, au début d'un test qui prouve le comportement d'une base EXISTANTE éteinte (rangement permis avant les contrôles).
-- Depuis 182, une base neuve (celle de chaque test) naît ALLUMÉE. Joué par le propriétaire des objets, comme l'orchestrateur.
create or replace function public.sans_validation_actif() returns boolean language sql stable parallel safe as $f$ select false $f$;
