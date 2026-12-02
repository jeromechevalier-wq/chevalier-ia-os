-- 050 : RETOUR ARRIÈRE. Remet registre_tables, mode_emploi_objets et mode_emploi_champs SANS espace_id, comme avant 050.
-- Ce n'est PAS une migration (le test 51 et outils/base/tester-espace-partout.mjs le jouent sur des bases jetables).
--
-- Ce qu'il fait, table par table :
--   1. il REFUSE (rien n'est changé) si un espace a une ligne EN SERVICE différente du modèle (autre texte, autre réglage, ou ligne absente
--      du modèle) : sans espace, il ne peut rester qu'UNE ligne par table / objet / champ, et il ne choisit pas entre deux textes ;
--      REMÈDE quand il refuse pour cette raison : jouer d'abord   select public.preparer_espaces();   (compte propriétaire des tables : elle
--      réaligne la copie de chaque espace sur le modèle), puis relancer ce script ;
--   2. il garde les lignes de l'espace modèle : ce sont les lignes d'avant 050 (mêmes identifiants) ;
--   3. il RETIRE les copies des autres espaces (faites par preparer_espace : des doubles exacts du modèle, ou des doubles archivés), et les
--      trois lignes du mode d'emploi nées de 050 (la colonne espace_id de ces trois tables). C'est la seule vraie suppression de la base :
--      ces tables refusent DELETE (déclencheur aa_socle_pas_de_suppression) ; le script coupe ce seul déclencheur le temps du retrait, puis
--      le remet, dans la même transaction. Aucune autre table n'est touchée, aucune ligne d'un client n'est effacée ;
--   4. il retire la règle de sécurité par ligne, la colonne espace_id (et avec elle les unicités « par espace »), remet les unicités d'avant
--      (nom_table ; objet ; objet + champ) et le déclencheur « qui et quand » sans espace ;
--   5. il retire les fonctions nées de 050 (preparer_espaces, preparer_espace, espaces_connus, registre_modele_tables, structure_debut,
--      structure_fin, espace_modele).
--
-- ENSUITE, DANS LA MÊME TRANSACTION : rejouer les migrations 001 à 049 du COMMIT D'AVANT 050 (elles remettent poser_socle,
-- remplir_mode_emploi, les fonctions de 009, 012 et 020 et les textes du registre comme avant). Tant que ce rejeu n'est pas fait, ces
-- fonctions sont celles d'après 050 et ne marchent plus. Utilisation (compte propriétaire des tables, depuis le dépôt au commit d'avant) :
--   begin;
--   set local lock_timeout = '5s';
--   \i <chemin de ce fichier>
--   \ir migrations/001_socle.sql   … puis toutes les migrations du commit d'avant, dans l'ordre, jusqu'à 049
--   commit;
-- Rejouable : sur une base sans espace_id sur ces tables, il ne fait rien. La sauvegarde prise avant l'installation reste le filet.
-- La porte et les écrans n'ont rien à changer : ils lisent ces tables de la même façon avant et après.

do $$
declare
  v_tables text[] := array['registre_tables', 'mode_emploi_objets', 'mode_emploi_champs'];
  v_cles text[] := array['nom_table', 'objet', 'objet, champ'];
  v_anciennes text[] := array['registre_tables_nom_table_key', 'mode_emploi_objets_objet_key', 'mode_emploi_champs_un'];
  v_modele text; v_t text; v_cle text; v_cols text; v_egal text; v_ecart text; v_n bigint; i int; f text;
begin
  if to_regclass('public.registre_tables') is null
     or not exists (select 1 from pg_attribute a where a.attrelid = 'public.registre_tables'::regclass and a.attname = 'espace_id' and not a.attisdropped) then
    raise notice '050-revenir : le registre n''a pas espace_id : rien à faire.';
    return;
  end if;
  execute 'select public.espace_modele()' into v_modele;
  perform set_config('app.utilisateur', 'migration', true);

  -- 1. D'abord tout vérifier (aucune table n'est changée si une seule ligne diffère).
  for i in 1 .. 3 loop
    v_t := v_tables[i]; v_cle := v_cles[i];
    continue when to_regclass('public.' || v_t) is null;
    continue when not exists (select 1 from pg_attribute a where a.attrelid = ('public.' || v_t)::regclass and a.attname = 'espace_id' and not a.attisdropped);
    execute format('lock table public.%I in access exclusive mode', v_t);
    execute format('alter table public.%I no force row level security', v_t);   -- le compte propriétaire voit alors tous les espaces
    select string_agg(format('m.%1$I is not distinct from x.%1$I', a.attname), ' and ' order by a.attnum) into v_cols
      from pg_attribute a
     where a.attrelid = ('public.' || v_t)::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
       and a.attname not in ('id', 'espace_id', 'cree_le', 'cree_par', 'modifie_le', 'modifie_par', 'archive_le', 'archive_par', 'par_ou');
    execute format(
      'select count(*), array_to_string((array_agg(x.espace_id || '' : '' || concat_ws(''.'', %2$s) order by x.espace_id, x.id))[1:5], '', '')
         from public.%1$I x
        where x.espace_id <> $1 and x.archive_le is null
          and not exists (select 1 from public.%1$I m where m.espace_id = $1 and m.archive_le is null and %3$s)',
      v_t, (select string_agg('x.' || c, ', ') from unnest(string_to_array(v_cle, ', ')) c), v_cols) into v_n, v_ecart using v_modele;
    if v_n > 0 then
      raise exception '050-revenir : % ligne(s) de % diffèrent du modèle dans un espace (ex. %) : retour arrière refusé, rien n''est changé', v_n, v_t, v_ecart
        using errcode = 'P0001', detail = 'espaces_differents';
    end if;
  end loop;

  -- 2 à 4. Retirer les copies, puis la colonne.
  for i in 1 .. 3 loop
    v_t := v_tables[i]; v_cle := v_cles[i];
    continue when to_regclass('public.' || v_t) is null;
    continue when not exists (select 1 from pg_attribute a where a.attrelid = ('public.' || v_t)::regclass and a.attname = 'espace_id' and not a.attisdropped);
    execute format('alter table public.%I disable trigger aa_socle_pas_de_suppression', v_t);
    execute format('delete from public.%I where espace_id <> $1', v_t) using v_modele;
    get diagnostics v_n = row_count;
    raise notice '050-revenir, % : % copie(s) d''espace retirée(s) ; les lignes du modèle restent', v_t, v_n;
    if v_t = 'mode_emploi_champs' then
      delete from public.mode_emploi_champs where champ = 'espace_id' and objet = any (v_tables);
    end if;
    execute format('alter table public.%I enable trigger aa_socle_pas_de_suppression', v_t);
    execute format('drop policy if exists espace_courant on public.%I', v_t);
    execute format('alter table public.%I disable row level security', v_t);
    execute format('alter table public.%I drop column espace_id', v_t);   -- emporte le contrôle de format et les unicités qui la contiennent
    execute format('alter table public.%I add constraint %I unique (%s)', v_t, v_anciennes[i], v_cle);
    execute format('drop trigger if exists aa_socle_qui_et_quand on public.%I', v_t);
    execute format('create trigger aa_socle_qui_et_quand before insert or update on public.%I for each row execute function public.socle_qui_et_quand(%L)',
                   v_t, 'sans_espace');
  end loop;

  -- 5. Les fonctions nées de 050.
  foreach f in array array['preparer_espaces()', 'preparer_espace(text)', 'espaces_connus()', 'registre_modele_tables()', 'structure_debut()',
                           'structure_fin()', 'espace_modele()'] loop
    execute format('drop function if exists public.%s', f);
  end loop;
  raise notice '050-revenir : fait. Rejouer maintenant les migrations 001 à 049 du commit d''avant 050, dans la même transaction.';
end $$;
