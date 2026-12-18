-- 125 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec l'accord du propriétaire et une sauvegarde de la base avant.
-- Retire la table `previsionnel_reperes` (avec ses repères : seulement des positions sur des PDF, rien d'autre ne les référence), sa fonction d'écriture, son déclencheur, sa liste fermée et sa ligne
-- du registre. Aucune autre table du module, aucune valeur lue, aucun solde, aucun montant n'est touché. Le code du serveur marche sans la table (il la cherche avant de s'en servir) : les cases
-- retrouvent « ⓘ » seul, sans cadre. Rejouer 125 recrée la table VIDE (les repères se refont par le rattrapage, scripts/125-rattrapage-reperes.mjs).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop function if exists public.previsionnel_noter_reperes(uuid, jsonb, boolean);
drop table if exists public.previsionnel_reperes;
drop function if exists public.previsionnel_reperes_archivage_seul();
drop function if exists public.liste_previsionnel_natures_reperes();
-- Le registre et le mode d'emploi refusent les suppressions : seul ce retour arrière les contourne, le temps de ces trois lignes (comme 091-volume.sql ; il faut le droit de le faire).
select public.structure_debut();
set session_replication_role = replica;
delete from public.mode_emploi_champs where objet = 'previsionnel_reperes';
delete from public.mode_emploi_objets where objet = 'previsionnel_reperes';
delete from public.registre_tables where nom_table = 'previsionnel_reperes';
set session_replication_role = origin;
select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
