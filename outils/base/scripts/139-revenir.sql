-- 139 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec l'accord du propriétaire et une sauvegarde de la base avant.
-- Retire les trois tables de la lecture des BL (lectures, essais, reprises), la vue, les fonctions et les listes fermées ; leurs lignes du registre et du mode d'emploi sont archivées.
-- Aucune autre table n'est touchée : ni achats_bl_recus, ni les factures, ni couts_ia (les coûts déjà payés restent, avec leur lecture_ref). Le code du serveur marche sans ces tables
-- (la routine finit « rien à lire »). Rejouer 139 recrée les tables VIDES et pose une NOUVELLE date d'installation (les BL rangés avant ne sont lus que par une reprise demandée).
-- Si la migration 157 (liens entre les BL et les factures) est installée, jouer 157-revenir.sql AVANT (ses vues dépendent de v_bl_recus et de cle_bl : sinon ce script s'arrête, rien n'est fait).
-- La ligne de journal_modifications laissée par les lectures reste : le journal ne perd jamais une ligne.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop view if exists public.v_bl_recus;
drop function if exists public.bl_reprise_preparer(integer, boolean);
drop table if exists public.achats_bl_reprises;
drop table if exists public.achats_bl_lectures;
drop table if exists public.achats_bl_lectures_commencees;
drop function if exists public.achats_bl_lectures_garde();
drop function if exists public.bl_lecture_depuis();
drop function if exists public.bl_raison_texte(text);
drop function if exists public.cle_bl(text);
drop function if exists public.liste_bl_lectures_origines();
drop function if exists public.liste_bl_lectures_gestes();
drop function if exists public.liste_bl_lectures_etats();
drop function if exists public.liste_bl_lectures_raisons();
drop function if exists public.liste_bl_essais_gestes();
-- Le registre et le mode d'emploi ne perdent jamais une ligne : on les ARCHIVE (règle 6 du socle). Rejouer 139 les réactive.
select public.structure_debut();
update public.mode_emploi_champs set archive_le = now() where objet in ('achats_bl_lectures', 'achats_bl_lectures_commencees', 'achats_bl_reprises') and archive_le is null;
update public.mode_emploi_objets set archive_le = now() where objet in ('achats_bl_lectures', 'achats_bl_lectures_commencees', 'achats_bl_reprises') and archive_le is null;
update public.registre_tables set archive_le = now() where nom_table in ('achats_bl_lectures', 'achats_bl_lectures_commencees', 'achats_bl_reprises') and archive_le is null;
select public.structure_fin();
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
