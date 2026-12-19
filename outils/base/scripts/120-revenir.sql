-- 120 : RETOUR ARRIÈRE. Retire SEULEMENT les droits du rôle porte sur les cinq tables « crmsql_ » et sur leurs fonctions : plus aucune lecture, aucune écriture, aucun appel.
-- Ce n'est PAS une migration (joué par le test 120).
-- GARDÉ exprès : les cinq tables, TOUTES leurs lignes (rien n'est effacé), le cadenas (déclencheur ab_crmsql_garde et sa fonction : sans lui, un rejeu de 007 seule
-- rendrait l'écriture directe à n8n) et les fonctions. Aucune suppression de donnée.
-- Pour réinstaller : migrations/120_crmsql.sql (elle remet les droits et ne double aucune étiquette).
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction (set local lock_timeout = '5s'). Rejouable.

do $$
declare t text; f text;
begin
  foreach t in array array['crmsql_organisations', 'crmsql_personnes', 'crmsql_etiquettes', 'crmsql_personnes_etiquettes', 'crmsql_organisations_etiquettes'] loop
    if to_regclass('public.' || t) is not null then
      execute format('revoke all on public.%I from porte', t);
    end if;
  end loop;
  foreach f in array array['crmsql_garde()', 'crmsql_refuser(text, text, text)', 'crmsql_verrou_nom()', 'crmsql_nettoyer_champs(text, jsonb)', 'crmsql_etiquettes_valides(uuid[])',
                           'crmsql_doublon_nom(text, text, uuid)', 'crmsql_assurer_etiquettes_interne()', 'crmsql_poser_etiquettes_protegees()',
                           'crmsql_creer_organisation(text, text, text, text, text, text, text, text, text, uuid[], boolean, text, uuid)',
                           'crmsql_creer_personne(text, uuid, text, text, text, text, text, text, uuid[], boolean, text, uuid)',
                           'crmsql_modifier_organisation(uuid, jsonb, timestamptz, boolean, text, uuid)', 'crmsql_modifier_personne(uuid, jsonb, timestamptz, boolean, text, uuid)',
                           'crmsql_archiver_organisation(uuid, text, uuid)', 'crmsql_archiver_personne(uuid, text, uuid)',
                           'crmsql_remettre_organisation(uuid, boolean, text, uuid)', 'crmsql_remettre_personne(uuid, boolean, text, uuid)',
                           'crmsql_poser_etiquettes_interne(text, uuid, uuid[], text, uuid)', 'crmsql_poser_etiquettes_personne(uuid, uuid[], text, uuid)',
                           'crmsql_poser_etiquettes_organisation(uuid, uuid[], text, uuid)'] loop
    if to_regprocedure('public.' || f) is not null then
      execute format('revoke all on function public.%s from porte', f);
    end if;
  end loop;
  -- Toute autre fonction du répertoire (celles des migrations suivantes, ex. crmsql_type_selon_genre de la 129) : même retrait. Ordre normal : 129-revenir, puis 122-revenir, puis ce script.
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'crmsql\_%' loop
    execute format('revoke all on function %s from porte', f);
  end loop;
end $$;
