-- 251-rattrapage : libère le numéro des factures DÉJÀ supprimées avant 251. MODIFIE DES DONNÉES EXISTANTES (la clé de ces fiches, et une ligne de journal par fiche) : seulement
-- avec l'accord ÉCRIT du propriétaire, après une sauvegarde. Jamais joué par une installation. Par le compte propriétaire des tables, ESPACE PAR ESPACE, EN UNE TRANSACTION
-- (psql -X -1 -v ON_ERROR_STOP=1 -v espace=<espace>, set local lock_timeout = '5s'). Indépendant de 250-rattrapage (qui ne touche pas aux supprimées).
--   Sans autre option : l'ESSAI seulement (rien n'est gardé). Avec « -v ecrire=oui » : l'essai, puis l'écriture. Rejouable : un second passage rend 0.
\if :{?espace}
\else
do $$ begin raise exception '251-rattrapage : donne l''espace (-v espace=<espace>)'; end $$;
\endif
\if :{?ecrire}
\else
\set ecrire non
\endif
select set_config('app.espace_id', :'espace', false) as espace, set_config('app.utilisateur', 'migration', false) as qui;
select public.liberer_numeros_supprimees(true) as essai;
select :'ecrire' = 'oui' as ecrire_oui \gset
\if :ecrire_oui
select public.liberer_numeros_supprimees(false) as ecriture;
\endif
