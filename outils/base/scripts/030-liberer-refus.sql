-- PÉRIMÉ depuis 040 : ne plus jouer. Depuis la migration 040 (décision de Jérôme du 30/11/2026), un refus en cours est la MÉMOIRE voulue d'une paire
-- refusée (l'IA ne la repropose plus) : ce script l'effacerait pour tout l'espace. Il refuse de tourner quand 040 est installée
-- (garde : la fonction oublier_refus_suggestion existe). Gardé pour l'historique (on ne supprime jamais un fichier).
--
-- À jouer seulement avec le oui de Jérôme, après installation de 030.
--
-- Libère les suggestions refusées AVANT la migration 030 (Achats, Articles, PR A57, décision de Jérôme du 29/11/2026 : on ne garde aucune trace
-- active d'une suggestion refusée). Pour CHAQUE refus en cours de l'espace donné (ligne de suggestions_refusees_tous dont archive_le est vide) :
--   - la ligne est ARCHIVÉE (archive_le = now()) : rien n'est effacé (jamais de DELETE), l'historique reste ;
--   - une ligne est écrite au journal (table « suggestions_refusees », l'article, « avant » = le refus, « après » = la raison), en plus de la ligne
--     automatique du socle (« update » sur suggestions_refusees_tous).
-- Effet : ces articles redeviennent « À rapprocher » pour la base aussi ; au prochain « Demander des suggestions à l'IA », l'IA peut les reproposer.
--
-- Ce n'est PAS une migration : tester.js ne le joue pas avec les migrations (le test 32 le joue sur une base jetable, avec des données inventées).
-- Utilisation (compte propriétaire des tables, UN espace à la fois, l'identifiant de l'espace en variable) :
--   psql -v ON_ERROR_STOP=1 -v espace=<identifiant de l'espace> -f outils/base/scripts/030-liberer-refus.sql
-- Rejouable : un second passage ne trouve plus rien à libérer (0 ligne).

\if :{?espace}
\else
\echo 'Donne l''espace : psql -v espace=<identifiant de l''espace> -f outils/base/scripts/030-liberer-refus.sql'
\quit
\endif

begin;
select set_config('app.espace_id', :'espace', true);
select set_config('app.utilisateur', 'migration', true);

do $$
declare v_s public.suggestions_refusees_tous%rowtype; v_n integer := 0;
begin
  if to_regprocedure('public.oublier_refus_suggestion(uuid, uuid, text, uuid)') is not null then
    raise exception 'Script PÉRIMÉ depuis 040 : un refus en cours est la mémoire voulue d''une paire refusée ; ne plus jouer ce script (rien n''a été fait).';
  end if;
  if to_regprocedure('public.annuler_refus_suggestion(uuid, uuid, numeric, text, uuid)') is null then
    raise exception 'Ce script demande la migration 030 (refuser_suggestion n''écrit plus de refus) : installe-la d''abord.';
  end if;
  perform public.espace_obligatoire();
  -- « where espace_id = » en plus de la sécurité par ligne : un compte qui passe outre (superutilisateur) ne touche pas aux autres espaces.
  for v_s in select s.* from public.suggestions_refusees_tous s
              where s.espace_id = public.espace_courant() and s.archive_le is null
              order by s.article_fournisseur_id for update loop
    update public.suggestions_refusees_tous set archive_le = now() where id = v_s.id and archive_le is null;
    perform public.journaliser_modification('suggestions_refusees', v_s.article_fournisseur_id, 'update', 'migration', null, to_jsonb(v_s),
      jsonb_build_object('archive_le', now(), 'raison', 'A57 : refuser une suggestion rend l''article libre (script 030-liberer-refus)'));
    v_n := v_n + 1;
  end loop;
  raise notice '030-liberer-refus : % refus libéré(s) dans l''espace %', v_n, public.espace_courant();
end $$;

commit;
