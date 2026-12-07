-- 067 : RETOUR ARRIÈRE. Retire au robot ses droits sur la trace de la relève (la table et ses lignes restent : rien ne se supprime). Ce n'est PAS une migration.
-- La relève s'arrête alors sans écrire. Compte propriétaire, psql -X -v ON_ERROR_STOP=1.
revoke select, insert on public.courrier_uids from robot_courrier;
