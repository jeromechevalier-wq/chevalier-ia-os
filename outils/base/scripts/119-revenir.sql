-- 119 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec l'accord de Jérôme et une sauvegarde de la base avant.
-- Retire le schéma « outillage » : la table suivi_migrations, ses deux fonctions et ses déclencheurs. ATTENTION : cela efface TOUTE l'histoire du suivi (une ligne par migration installée,
-- avec ses dates). Aucune autre table, vue, fonction ou donnée n'est touchée. L'installateur (installer.js) recrée la table à son passage suivant ; le rattrapage
-- (rattrapage-suivi-migrations.js) enregistre de nouveau les migrations déjà installées, sans date.
-- Le déclencheur qui refuse les suppressions n'arrête pas un « drop schema » : c'est volontaire (retour arrière), d'où l'accord de Jérôme.
-- ATTENTION : « cascade » emporte AUSSI tout ce qu'on rangera un jour d'autre dans le schéma « outillage » : relire son contenu avant de jouer ce script.
drop schema if exists outillage cascade;
