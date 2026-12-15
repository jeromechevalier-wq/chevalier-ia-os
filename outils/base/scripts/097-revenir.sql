-- 097 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable.
-- Ne refuse jamais (relecture Fable du 15/12/2026) : deux parties.
--   L'UNITÉ : remet l'unité de référence SOUS CADENAS (déclencheur ac_unite_figee de 021, posé AVANT de retirer ac_unite_par_fonction : jamais un instant sans cadenas),
--     retire changer_unite_reference, unite_reference_impact et la garde de 097, et remet la phrase d'origine du mode d'emploi. Les unités déjà changées RESTENT
--     (aucune ligne n'est réécrite) ; la colonne unite_changee_le reste aussi (vide ou datée), personne ne l'écrit plus.
--   LES NOTES : comme 093-revenir, seuls les droits de `porte` sont retirés (sur la table et sur ajouter_note_article_reference) : les notes RESTENT, rien n'est effacé ;
--     la table, son cadenas et la fonction restent (le registre et le mode d'emploi ne s'effacent jamais).
-- ATTENTION : un rejeu de 007 après ce retour arrière redonne à `porte` des droits sur la table des notes (le cadenas refuse quand même toute écriture directe).
-- Pour tout remettre : migrations/097_notes_unite_reference.sql (rejouable).
do $revenir$
declare v_avant text := coalesce(current_setting('app.espace_id', true), '');
begin
  perform set_config('lock_timeout', '5s', true);
  perform set_config('app.utilisateur', 'migration', true);

  -- Les notes : les droits seulement.
  if to_regclass('public.notes_articles_reference') is not null then
    execute 'revoke all on public.notes_articles_reference from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture';
  end if;
  if to_regprocedure('public.ajouter_note_article_reference(uuid, text, text, uuid)') is not null then
    execute 'revoke all on function public.ajouter_note_article_reference(uuid, text, text, uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture';
  end if;

  -- L'unité : l'ancien cadenas d'abord, puis le nouveau est retiré.
  if not exists (select 1 from pg_trigger where tgrelid = 'public.articles_reference'::regclass and tgname = 'ac_unite_figee') then
    create trigger ac_unite_figee before update on public.articles_reference
      for each row execute function public.cle_metier_garde('toujours', 'unite_reference');
  end if;
  drop trigger if exists ac_unite_par_fonction on public.articles_reference;
  drop function if exists public.changer_unite_reference(uuid, text, text, uuid);
  drop function if exists public.unite_reference_impact(uuid);
  drop function if exists public.articles_reference_unite_garde();

  perform public.structure_debut();
  update public.mode_emploi_champs set phrase_cadenas = 'L''unité de référence se choisit à la création.', modifiable = 'non'
   where espace_id = public.espace_modele() and objet = 'articles_reference' and champ = 'unite_reference';
  perform public.structure_fin();
  perform public.preparer_espaces();
  perform set_config('app.espace_id', v_avant, true);
  perform set_config('app.utilisateur', '', true);
end $revenir$;
