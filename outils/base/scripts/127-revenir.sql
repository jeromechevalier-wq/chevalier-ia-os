-- 127 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec l'accord du propriétaire et une sauvegarde de la base avant.
-- Retire la table `factures_reperes` (avec ses repères : seulement des positions sur des PDF, rien d'autre ne les référence), ses fonctions, son déclencheur, sa liste fermée ; ses lignes du registre et du mode d'emploi sont archivées.
-- Aucune ligne de facture, aucun scan, aucune décision, aucun montant n'est touché. Le code du serveur marche sans la table (il la cherche avant de s'en servir). Rejouer 127 recrée la table VIDE
-- (les repères se refont par le rattrapage, scripts/127-rattrapage-reperes-factures.mjs). La ligne de journal_modifications laissée par les repères reste : le journal ne perd jamais une ligne.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop function if exists public.factures_noter_reperes(uuid, jsonb, boolean);
drop table if exists public.factures_reperes;
drop function if exists public.factures_reperes_garde();
drop function if exists public.liste_factures_natures_reperes();
-- Le registre et le mode d'emploi ne perdent jamais une ligne : on les ARCHIVE (règle 6 du socle). Rejouer 127 les réactive.
select public.structure_debut();
update public.mode_emploi_champs set archive_le = now() where objet = 'factures_reperes' and archive_le is null;
update public.mode_emploi_objets set archive_le = now() where objet = 'factures_reperes' and archive_le is null;
update public.registre_tables set archive_le = now() where nom_table = 'factures_reperes' and archive_le is null;
select public.structure_fin();
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
