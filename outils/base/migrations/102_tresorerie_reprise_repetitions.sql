-- 102 : Trésorerie, correctif de la reprise « 7 bis » de 084 (les dépenses qui reviennent créées par la PR 4, sans ligne rattachée).
-- PAS ENCORE INSTALLÉE. Installation : avec l'accord du propriétaire, une sauvegarde avant et une répétition à blanc ; l'espace concerné prévenu. Prérequis : 084.
--
-- Pourquoi : la reprise 7 bis de 084 est jouée par le compte d'installation. Sur Cloud SQL, ce compte n'est PAS superutilisateur ; la sécurité par ligne est FORCÉE sur les tables de la
-- trésorerie et la règle restrictive tresorerie_acces_ouvert() n'ouvre qu'au rôle porte. La boucle de 084 ne voyait donc AUCUNE ligne : elle ne rattachait rien, sans erreur.
-- (Les tests le cachaient : joués par un superutilisateur, qui passe outre la sécurité par ligne.) 084 est déjà installée : son SQL ne change plus (REGLES.md), d'où ce fichier.
--
-- Ce que fait ce fichier, en UN seul bloc (tout ou rien, même hors transaction) :
--   1. Lève le « forcé » de la sécurité par ligne sur tresorerie_repetitions, tresorerie_lignes et tresorerie_echeances (le propriétaire des tables, qui joue la migration, les voit alors
--      toutes, de tous les espaces).
--   2. Rejoue la reprise de 084 7 bis, avec une condition de plus : la ligne rattachée est du MÊME ESPACE que la dépense (le propriétaire voit tous les espaces). Rien d'autre ne change :
--      seulement les dépenses non arrêtées, non archivées et SANS aucune ligne rattachée ; la ligne saisie de même société, même montant et même jour du mois (la plus récente) ;
--      la prochaine date repart de cette ligne, jamais dans le passé. Une dépense sans ligne correspondante reste telle quelle. Aucun historique écrit (comme 084).
--   3. Dit le nombre de dépenses rattachées (« raise warning », visible à l'installation).
--   4. Remet le « forcé » sur les trois tables, puis VÉRIFIE qu'elles sont toutes forcées : sinon tout le bloc échoue et rien n'est gardé.
-- Rejouable : une dépense rattachée a une ligne, elle n'est plus jamais reprise. Verrou attendu 5 s au plus. Prouvée par le test 84_tresorerie_societes.sql (mode normal ET
-- --comme-cloudsql), et jouée par les tests 51 et 56. Pas de retour arrière : un rattachement se défait à l'écran (fiche de la dépense).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$
declare v_r record; v_l uuid; v_d date; v_p date; v_garde integer; v_n integer := 0; v_t text; v_pas_forcees text;
begin
  perform set_config('lock_timeout', '5s', true);
  if to_regclass('public.tresorerie_repetitions') is null or to_regprocedure('public.tresorerie_occurrence_suivante(date,text,integer)') is null then
    raise exception '102 demande la migration 084 (les dépenses qui reviennent de la trésorerie) : installe 084 d''abord';
  end if;

  -- 1. Le « forcé » levé, le temps du bloc seulement.
  foreach v_t in array array['tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances'] loop
    execute format('alter table public.%I no force row level security', v_t);
  end loop;

  -- 2. La reprise de 084 7 bis, espace par espace.
  perform set_config('app.utilisateur', 'migration', true);
  perform set_config('app.tresorerie_porte', '1', true);
  for v_r in select r.* from public.tresorerie_repetitions r
              where r.arretee_le is null and r.archive_le is null and not exists (select 1 from public.tresorerie_lignes l where l.repetition_id = r.id) order by r.id loop
    perform set_config('app.espace_id', v_r.espace_id, true);
    select l.id, e.date_saisie into v_l, v_d
      from public.tresorerie_lignes l join public.tresorerie_echeances e on e.ligne_id = l.id and e.rang = 1 and e.remplacee_le is null
     where l.espace_id = v_r.espace_id and l.societe_id = v_r.societe_id and l.origine = 'saisie' and l.repetition_id is null and l.archive_le is null
       and l.montant_ttc = v_r.montant and e.date_saisie is not null and extract(day from e.date_saisie)::integer = v_r.jour
     order by e.date_saisie desc, l.id desc limit 1;
    if v_l is not null then
      update public.tresorerie_lignes set repetition_id = v_r.id where id = v_l;
      v_p := public.tresorerie_occurrence_suivante(v_d, v_r.periodicite, v_r.jour);
      v_garde := 0;
      while v_p < public.tresorerie_aujourdhui() and v_garde < 400 loop
        v_p := public.tresorerie_occurrence_suivante(v_p, v_r.periodicite, v_r.jour);
        v_garde := v_garde + 1;
      end loop;
      update public.tresorerie_repetitions set prochaine_le = v_p where id = v_r.id;
      v_n := v_n + 1;
    end if;
    v_l := null;
  end loop;
  perform set_config('app.tresorerie_porte', '', true);
  perform set_config('app.espace_id', '', true);

  -- 3. Le compte rendu.
  raise warning '102 : reprise des dépenses qui reviennent : % dépense(s) rattachée(s) à leur ligne saisie', v_n;

  -- 4. Le « forcé » remis, puis vérifié.
  foreach v_t in array array['tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances'] loop
    execute format('alter table public.%I force row level security', v_t);
  end loop;
  select string_agg(c.relname::text, ', ' order by c.relname) into v_pas_forcees
    from pg_class c
   where c.relnamespace = 'public'::regnamespace
     and c.relname in ('tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances')
     and not (c.relrowsecurity and c.relforcerowsecurity);
  if v_pas_forcees is not null then
    raise exception '102 : la sécurité par ligne n''est plus forcée sur : % (rien n''est gardé)', v_pas_forcees;
  end if;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
