-- 080 : l'heure d'ARRIVÉE de chaque IBAN d'une facture (11/12/2026, « IBAN connu par l'historique »).
-- INSTALLÉE dans l'espace pilote le 11/12/2026 (base d'essai puis production). Installation : avec l'accord du propriétaire, une sauvegarde avant et une répétition à blanc. Ne dépend que de 003 et 004.
-- Numéro 080 : 077 est pris par une PR ouverte, 078 et 079 sont réservés.
--
-- Pourquoi : la vue `factures` montre l'IBAN du DERNIER scan d'une facture, mais son heure de création (`created_at`) est celle du PREMIER. Un second scan
-- arrivé après la mise en service, sur une ancienne facture dont le premier scan n'avait pas d'IBAN, ferait passer l'IBAN du fraudeur pour « connu ».
-- Cette vue donne, pour chaque facture et chaque IBAN lu sur ses scans, l'heure d'arrivée du PREMIER scan qui le porte (`copie_le`, écrit par l'horloge de la base,
-- jamais par l'expéditeur, n8n ou un écran) et le nombre de scans qui le portent. Le code juge l'heure du scan qui porte l'IBAN, et écarte toute facture qui a eu
-- plus d'un IBAN (achatsfactures/controles.js, historiqueDepuisFactures).
--
-- Une VUE en lecture seule (security_invoker : la sécurité par ligne de factures_scans s'applique, chaque espace ne voit que ses scans) : aucune donnée lue sur le PDF
-- hors l'IBAN normalisé, aucune table, aucune écriture, aucune ligne touchée. Droits : porte seulement (l'écran et l'assistant passent par la porte). Rejouable.
-- Sans cette vue (base pas encore installée) : le code ne rend aucun IBAN « connu » (comportement d'avant).

do $$ begin
  if to_regclass('public.factures_scans') is null then
    raise exception '080 demande les migrations 003 et 004';
  end if;
end $$;

create or replace view public.v_factures_ibans_arrivee with (security_invoker = true) as
select s.espace_id, s.facture_id, s.iban_normalise, min(s.copie_le) as premiere_arrivee_le, count(*)::integer as nb_scans
  from public.factures_scans s
 where s.facture_id is not null and s.iban_normalise is not null and s.iban_normalise <> ''
 group by s.espace_id, s.facture_id, s.iban_normalise;

revoke all on public.v_factures_ibans_arrivee from public, porte, robot_reflets, indicateurs;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'robot_courrier') then execute 'revoke all on public.v_factures_ibans_arrivee from robot_courrier'; end if;
  if exists (select 1 from pg_roles where rolname = 'robot_lecture') then execute 'revoke all on public.v_factures_ibans_arrivee from robot_lecture'; end if;
end $$;
grant select on public.v_factures_ibans_arrivee to porte;
