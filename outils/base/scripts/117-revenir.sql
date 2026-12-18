-- 117 : RETOUR ARRIÈRE (pas une migration ; joué par le test 117). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord de Jérôme et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE DE FACTURE.
--   1. Les deux fonctions archiver_facture et desarchiver_facture reprennent leur définition de 005, MOT POUR MOT ; leurs droits sont ceux de 007 (à rejouer : « revoke / grant » ci-dessous).
--   2. Le déclencheur aa_fin_archivage et sa fonction sont retirés : l'archivage peut de nouveau s'écrire (par ces fonctions seulement, comme avant).
--   3. Le mode d'emploi de archive_le redevient celui de 013 (« modifiable après la décision »).
--   NE RÉ-ARCHIVE PAS : les factures désarchivées par 117 restent désarchivées. Leurs dates et personnes d'origine sont au journal (journal_modifications : table « factures », action
--   « desarchiver », personne « migration », colonne avant = { archivee_le, archivee_par }) ; les ré-archiver demande une requête à écrire au cas par cas, avec l'accord de Jérôme.
-- Pour tout remettre : migrations/117_fin_archivage_factures.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

drop trigger if exists aa_fin_archivage on public.factures_identite;
drop function if exists public.factures_fin_archivage();

-- 1. Les définitions de 005 (copiées mot pour mot).
create or replace function public.archiver_facture(p_facture_id uuid, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_statut public.statut_facture; v_archivee timestamptz;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Archivage : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform 1 from public.factures_identite where id = p_facture_id for update;
  select f.statut, f.archivee_le into v_statut, v_archivee from public.factures f where f.id = p_facture_id;
  if not found then
    raise exception 'Facture introuvable : %', p_facture_id using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if v_statut = 'a_valider' then
    raise exception 'Archivage refusé : seule une facture déjà acceptée ou refusée peut être archivée' using errcode = 'P0001', detail = 'archivage_facture_non_decidee';
  end if;
  if v_archivee is not null then
    raise exception 'Archivage refusé : la facture est déjà archivée' using errcode = 'P0001', detail = 'archivage_deja_fait';
  end if;
  perform set_config('app.archive_qui_id', coalesce(p_qui_id::text, ''), true);
  update public.factures set archivee_le = now(), archivee_par = btrim(p_qui) where id = p_facture_id;
  perform set_config('app.archive_qui_id', '', true);
end $$;

create or replace function public.desarchiver_facture(p_facture_id uuid, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_archivee timestamptz;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Désarchivage : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform 1 from public.factures_identite where id = p_facture_id for update;
  select f.archivee_le into v_archivee from public.factures f where f.id = p_facture_id;
  if not found then
    raise exception 'Facture introuvable : %', p_facture_id using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if v_archivee is null then
    raise exception 'Désarchivage refusé : la facture n''est pas archivée' using errcode = 'P0001', detail = 'facture_non_archivee';
  end if;
  perform set_config('app.desarchive_qui', btrim(p_qui), true);
  perform set_config('app.desarchive_qui_id', coalesce(p_qui_id::text, ''), true);
  update public.factures set archivee_le = null, archivee_par = null where id = p_facture_id;
  perform set_config('app.desarchive_qui', '', true);
  perform set_config('app.desarchive_qui_id', '', true);
end $$;

-- Les droits d'avant (007 donnait le droit à porte, robot_reflets et indicateurs ; ici seul porte le reçoit : plus étroit, donc plus sûr).
revoke all on function public.archiver_facture(uuid, text, uuid) from public;
revoke all on function public.desarchiver_facture(uuid, text, uuid) from public;
grant execute on function public.archiver_facture(uuid, text, uuid), public.desarchiver_facture(uuid, text, uuid) to porte;

-- 3. Le mode d'emploi de 013.
do $$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), '');
begin
  foreach v_e in array array_append(public.espaces_connus(), public.espace_modele()) loop
    perform set_config('app.espace_id', v_e, true);
    update public.mode_emploi_champs
       set modifiable = 'apres_decision', phrase_cadenas = public.phrase_mode_emploi('archive_non_decidee')
     where objet = 'factures_identite' and champ = 'archive_le';
  end loop;
  perform set_config('app.espace_id', v_avant, true);
end $$;
