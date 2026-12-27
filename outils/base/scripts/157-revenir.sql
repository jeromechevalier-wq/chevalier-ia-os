-- 157 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec l'accord du propriétaire et une sauvegarde de la base avant.
-- N'EFFACE AUCUNE LIGNE : la table achats_bl_liens et ses lignes restent, lisibles par le propriétaire ; les corrections de numéro (achats_bl_lectures) restent aussi. Il retire les trois
-- vues et les fonctions (le serveur répond « pas encore installé »), reprend à porte tout droit d'écrire, et ARCHIVE les lignes du registre et du mode d'emploi.
-- Rejouer 157 remet tout : les liens reviennent. À jouer AVANT 139-revenir.sql (les vues de 157 dépendent de v_bl_recus et de cle_bl). Rejouable.
-- Depuis 222 (choix « BL » par ligne) : son retour arrière est joué D'ABORD, sinon la protection de ces choix à la relecture partirait sans le dire.
do $$ begin
  if to_regprocedure('public.choisir_bl(uuid, text, uuid, text, text, bigint)') is not null then
    raise exception '157-revenir : la migration 222 est installée, joue d''abord scripts/222-revenir.sql';
  end if;
end $$;
-- Depuis 235 (liste « Bons de livraison ») : sa vue lit v_bl_rapprochement, son retour arrière est joué D'ABORD.
do $$ begin
  if to_regclass('public.v_bl_liste') is not null then
    raise exception '157-revenir : la migration 235 est installée, joue d''abord scripts/235-revenir.sql';
  end if;
end $$;
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop view if exists public.v_bl_facture;
drop view if exists public.v_bl_rapprochement;
drop view if exists public.v_bons_facture;
drop function if exists public.valider_lien_bl(uuid, text, uuid, bigint, text, boolean);
drop function if exists public.refuser_lien_bl(uuid, text, uuid, bigint);
drop function if exists public.reprendre_lien_bl(uuid, text, uuid, bigint);
drop function if exists public.defaire_lien_bl(uuid, text, uuid, bigint);
drop function if exists public.corriger_numero_bl(uuid, text, text, bigint, boolean);
drop function if exists public.bl_lien_geste(uuid, text, uuid, bigint, text);
drop function if exists public.bl_lien_ecrire(uuid, text, uuid, text, boolean, uuid);
drop function if exists public.bl_lien_reponse(uuid, text, uuid, text, bigint);
drop function if exists public.bl_verrouiller(uuid);
drop function if exists public.bl_exiger_personne();
drop function if exists public.bl_autre_facture(uuid, uuid);
drop function if exists public.bl_bons_de_facture(uuid);
drop function if exists public.bl_alerte_texte(text, text);
drop function if exists public.bl_obstacle(text, text, date, text, text, date);
revoke all on public.achats_bl_liens from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
do $$ begin
  if to_regclass('public.achats_bl_lectures') is not null then
    revoke insert (bl_recu_id, origine, geste, numero, fournisseur, siren, date_bon, etat) on public.achats_bl_lectures from porte;
  end if;
end $$;
-- Le registre et le mode d'emploi ne perdent jamais une ligne : on les ARCHIVE (règle 6 du socle). Rejouer 157 les réactive.
select public.structure_debut();
update public.mode_emploi_champs set archive_le = now() where objet = 'achats_bl_liens' and archive_le is null;
update public.mode_emploi_objets set archive_le = now() where objet = 'achats_bl_liens' and archive_le is null;
update public.registre_tables set archive_le = now() where nom_table = 'achats_bl_liens' and archive_le is null;
select public.structure_fin();
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
