-- 050 : COMPARAISON « APRÈS » du registre et du mode d'emploi avec leur photo de scripts/050-avant.sql, pour l'espace posé (app.espace_id).
-- Ce n'est PAS une migration (le test 51 et tester-espace-partout.mjs le jouent sur des bases jetables). Procédure : en tête de 050-avant.sql.
-- Pour chaque table : nombre de lignes de l'espace, « en trop » (lignes de l'espace absentes de la photo) et « en moins » (lignes de la photo
-- absentes de l'espace) : mêmes lignes, mêmes phrases. Au moindre écart : erreur « 050 : contenu différent », ce qui fait échouer la
-- transaction (rien n'est installé). Un espace SANS aucune ligne est refusé aussi (nom mal écrit, ou espace jamais préparé).
-- Lecture seule : rien n'est écrit, pas même dans la table temporaire.
--
-- Les SEULES différences attendues entre avant et après 050, mises de côté par ce script :
--   1. le texte « explication » des trois lignes du registre qui décrivent registre_tables, mode_emploi_objets et mode_emploi_champs
--      (il disait « sans espace » ; il dit maintenant « une copie par espace ») ;
--   2. trois lignes nouvelles du mode d'emploi des champs : la colonne espace_id de ces trois tables (elle n'existait pas).

do $$
declare
  v_tables text[] := array['registre_tables', 'mode_emploi_objets', 'mode_emploi_champs'];
  v_cles text[] := array['x.nom_table', 'x.objet', 'x.objet || ''.'' || x.champ'];
  v_structure text[] := array['registre_tables', 'mode_emploi_objets', 'mode_emploi_champs'];
  v_e text := public.espace_courant();
  i int; v_n bigint; v_trop bigint; v_moins bigint; v_ecart text := ''; v_exemple text; v_ici text;
begin
  if v_e is null then
    raise exception '050-apres : aucun espace posé (select set_config(''app.espace_id'', ''<espace>'', true) d''abord)';
  end if;
  if to_regclass('pg_temp.avant_050') is null then
    raise exception '050-apres : pas de photo « avant » dans cette séance (jouer scripts/050-avant.sql d''abord)';
  end if;
  for i in 1 .. 3 loop
    -- Les lignes de l'espace, au même format que la photo ; les deux différences attendues sont mises de côté des deux côtés.
    v_ici := format(
      'select %s as cle, (to_jsonb(x) - array[''id'', ''espace_id'', ''cree_le'', ''cree_par'', ''modifie_le'', ''modifie_par'', ''archive_le'', ''archive_par'', ''par_ou''])
                         || jsonb_build_object(''archive'', x.archive_le is not null) as contenu
         from public.%I x where x.espace_id = %L', v_cles[i], v_tables[i], v_e);
    if i = 1 then
      v_ici := format('select s.cle, case when s.cle = any (%L::text[]) then s.contenu - ''explication'' else s.contenu end as contenu from (%s) s', v_structure, v_ici);
    elsif i = 3 then
      v_ici := format('select s.cle, s.contenu from (%s) s where not (s.contenu ->> ''champ'' = ''espace_id'' and s.contenu ->> ''objet'' = any (%L::text[]))', v_ici, v_structure);
    end if;
    execute format('select count(*) from (%s) s', v_ici) into v_n;
    if v_n = 0 then
      raise exception '050 : l''espace % n''a aucune ligne dans % (nom mal écrit, ou espace jamais préparé : select public.preparer_espace(''%'');)', v_e, v_tables[i], v_e
        using errcode = 'P0001', detail = 'espace_sans_structure';
    end if;
    execute format(
      'with ici as (%1$s),
            photo as (select p.cle, case when %2$L = ''registre_tables'' and p.cle = any (%3$L::text[]) then p.contenu - ''explication'' else p.contenu end as contenu
                        from avant_050 p where p.table_nom = %2$L
                         and not (%2$L = ''mode_emploi_champs'' and p.contenu ->> ''champ'' = ''espace_id'' and p.contenu ->> ''objet'' = any (%3$L::text[])))
       select (select count(*) from (select * from ici except all select * from photo) d),
              (select count(*) from (select * from photo except all select * from ici) d),
              (select string_agg(d.cle, '', '') from (select a.cle from (select * from ici except all select * from photo) a
                                                     union select b.cle from (select * from photo except all select * from ici) b limit 5) d)',
      v_ici, v_tables[i], v_structure) into v_trop, v_moins, v_exemple;
    raise notice '050-apres, espace %, % : % lignes, en trop = %, en moins = %', v_e, v_tables[i], v_n, v_trop, v_moins;
    if v_trop <> 0 or v_moins <> 0 then
      v_ecart := v_ecart || format(' %s (en trop %s, en moins %s ; ex. %s)', v_tables[i], v_trop, v_moins, v_exemple);
    end if;
  end loop;
  if v_ecart <> '' then
    raise exception '050 : contenu différent, espace % :%', v_e, v_ecart;
  end if;
end $$;
