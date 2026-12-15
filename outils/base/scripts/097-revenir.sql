-- 097 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable.
-- Remet l'unité de référence SOUS CADENAS (déclencheur ac_unite_figee de 021, phrase d'origine du mode d'emploi), retire les trois fonctions de 097 et les droits de `porte` sur la table des notes.
-- REFUSE de tourner s'il existe une note (dans un espace) : « des notes existent : sauvegarde d'abord ». Le contrôle et le retour sont dans le MÊME bloc : un refus ne laisse rien à moitié fait.
-- La table des notes elle-même RESTE (vide) : le registre et le mode d'emploi ne s'effacent jamais (le socle refuse toute suppression) ; décision prise seul, comme 093-revenir.
-- Les unités déjà changées par la fonction RESTENT (aucune ligne n'est réécrite).
-- ATTENTION : un rejeu de 007 après ce retour arrière redonne à `porte` des droits sur la table des notes (le cadenas refuse quand même toute écriture sans la fonction, qui n'existe plus).
-- Pour tout remettre : migrations/097_notes_unite_reference.sql (rejouable).
do $revenir$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), ''); v_n bigint := 0; v_x bigint;
begin
  perform set_config('lock_timeout', '5s', true);
  perform set_config('app.utilisateur', 'migration', true);
  if to_regclass('public.notes_articles_reference') is not null then
    -- La sécurité par ligne est forcée, même pour le propriétaire : on compte espace par espace (comme 095-revenir.sql).
    foreach v_e in array public.espaces_connus() || public.espace_modele() loop
      perform set_config('app.espace_id', v_e, true);
      execute 'select count(*) from public.notes_articles_reference n where n.espace_id = $1' into v_x using v_e;
      v_n := v_n + v_x;
    end loop;
    perform set_config('app.espace_id', v_avant, true);
    if v_n > 0 then
      raise exception '097-revenir : refusé : des notes existent (% note(s)) : sauvegarde d''abord, ou garde 097.', v_n;
    end if;
    execute 'revoke all on public.notes_articles_reference from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture';
  end if;

  drop function if exists public.ajouter_note_article_reference(uuid, text, text, uuid);
  drop function if exists public.changer_unite_reference(uuid, text, text, uuid);
  drop function if exists public.unite_reference_impact(uuid);
  drop trigger if exists ac_unite_par_fonction on public.articles_reference;
  drop function if exists public.articles_reference_unite_garde();
  if not exists (select 1 from pg_trigger where tgrelid = 'public.articles_reference'::regclass and tgname = 'ac_unite_figee') then
    create trigger ac_unite_figee before update on public.articles_reference
      for each row execute function public.cle_metier_garde('toujours', 'unite_reference');
  end if;

  perform public.structure_debut();
  update public.mode_emploi_champs set phrase_cadenas = 'L''unité de référence se choisit à la création.', modifiable = 'non'
   where espace_id = public.espace_modele() and objet = 'articles_reference' and champ = 'unite_reference';
  perform public.structure_fin();
  perform public.preparer_espaces();
  perform set_config('app.espace_id', v_avant, true);
  perform set_config('app.utilisateur', '', true);
end $revenir$;
