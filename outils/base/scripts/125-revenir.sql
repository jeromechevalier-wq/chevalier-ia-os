-- 125 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec l'accord du propriétaire et une sauvegarde de la base avant.
-- Retire la table `previsionnel_reperes` (avec ses repères : seulement des positions sur des PDF, rien d'autre ne les référence), sa fonction d'écriture, son déclencheur, sa liste fermée ; ses lignes du registre et du mode d'emploi sont archivées. Aucune autre table du module, aucune valeur lue, aucun solde, aucun montant n'est touché. Le code du serveur marche sans la table (il la cherche avant de s'en servir) : les cases
-- retrouvent « ⓘ » seul, sans cadre. Rejouer 125 recrée la table VIDE (les repères se refont par le rattrapage, scripts/125-rattrapage-reperes.mjs).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop function if exists public.previsionnel_noter_reperes(uuid, jsonb, boolean);
drop table if exists public.previsionnel_reperes;
drop function if exists public.previsionnel_reperes_archivage_seul();
drop function if exists public.liste_previsionnel_natures_reperes();
-- Le registre et le mode d'emploi ne perdent jamais une ligne : on les ARCHIVE (règle 6 du socle). Rejouer 125 les réactive.
select public.structure_debut();
update public.mode_emploi_champs set archive_le = now() where objet = 'previsionnel_reperes' and archive_le is null;
update public.mode_emploi_objets set archive_le = now() where objet = 'previsionnel_reperes' and archive_le is null;
update public.registre_tables set archive_le = now() where nom_table = 'previsionnel_reperes' and archive_le is null;
select public.structure_fin();
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
