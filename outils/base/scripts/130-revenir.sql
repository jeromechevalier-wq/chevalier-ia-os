-- TEMPORAIRE : à retirer une fois le rattrapage joué dans les deux espaces à base (voir .github/A-FAIRE.md et docs/outils-reglages.md).
-- 130 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec l'accord du propriétaire et une sauvegarde de la base avant.
-- Retire la table `factures_reperes_passages` (avec ses passages : seulement des identifiants, des mots d'état et des coûts), ses fonctions, son déclencheur, ses listes fermées ; ses lignes du registre et du
-- mode d'emploi sont archivées. Aucune ligne de facture, aucun scan, aucune décision, aucun montant, AUCUN REPÈRE (la table factures_reperes de la 127) n'est touché : les repères déjà rangés restent.
-- Le coût noté reste dans couts_ia (jamais effacé). Le code du serveur marche sans la table (l'action d'état répond « non installé »). Rejouer 130 recrée la table VIDE.
-- La ligne de journal_modifications laissée par les passages reste : le journal ne perd jamais une ligne.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop function if exists public.factures_passages_annuler_essai(uuid);
drop function if exists public.factures_passages_noter(uuid, text, jsonb);
drop table if exists public.factures_reperes_passages;
drop function if exists public.factures_reperes_passages_garde();
drop function if exists public.liste_factures_passages_genres();
drop function if exists public.liste_factures_passages_issues();
drop function if exists public.liste_factures_passages_etapes();
-- Le registre et le mode d'emploi ne perdent jamais une ligne : on les ARCHIVE (règle 6 du socle). Rejouer 130 les réactive.
select public.structure_debut();
update public.mode_emploi_champs set archive_le = now() where objet = 'factures_reperes_passages' and archive_le is null;
update public.mode_emploi_objets set archive_le = now() where objet = 'factures_reperes_passages' and archive_le is null;
update public.registre_tables set archive_le = now() where nom_table = 'factures_reperes_passages' and archive_le is null;
select public.structure_fin();
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
