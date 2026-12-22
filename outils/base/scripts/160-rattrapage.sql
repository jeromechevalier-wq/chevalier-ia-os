-- 160-rattrapage : rend leur clé de numéro aux fiches gardées dont la copie était DÉJÀ rejetée avant 160. MODIFIE DES DONNÉES EXISTANTES (la clé de ces fiches, et une ligne de
-- journal par fiche) : seulement avec l'accord ÉCRIT du propriétaire, après une sauvegarde, avec les nombres de scripts/160-comptage.sql sous les yeux.
-- Par le compte propriétaire des tables, ESPACE PAR ESPACE, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1 -v espace=<espace>, set local lock_timeout = '5s').
--   Sans autre option : l'ESSAI seulement (rien n'est gardé). Avec « -v ecrire=oui » : l'essai, puis l'écriture.
-- Rejouable : un second passage rend 0 clé. L'essai et l'écriture rendent les mêmes nombres.
\if :{?espace}
\else
do $$ begin raise exception '160-rattrapage : donne l''espace (-v espace=<espace>)'; end $$;
\endif
\if :{?ecrire}
\else
\set ecrire non
\endif
select set_config('app.espace_id', :'espace', false) as espace, set_config('app.utilisateur', 'migration', false) as qui;
select public.rattraper_cles_rejetees(true) as essai;
select :'ecrire' = 'oui' as ecrire_oui \gset
\if :ecrire_oui
select public.rattraper_cles_rejetees(false) as ecriture;
\endif
