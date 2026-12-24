-- 198 : RETOUR ARRIÈRE (pas une migration ; joué par le test 198). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec une sauvegarde avant. Rejouable.
-- S'ARRÊTE SANS RIEN FAIRE si factures_meme_defaits contient une ligne : les scans cachés reviendraient sur des saisies qui comptent (à décider avec le propriétaire).
-- Retire la fonction, la vue, les trois règles de lecture et le droit neuf de la porte, remet les deux cadenas des lignes (012, et le verrou de 140 mot pour mot) et l'ancien index. N'écrit ni ne retire aucune ligne ;
-- la table vide reste. À jouer AVANT 191-revenir.sql et 128-revenir.sql. Pour tout remettre : migrations/198_deux_factures_differentes.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  -- « no force » le temps du comptage : le propriétaire voit alors les lignes de tous les espaces.
  alter table public.factures_meme_defaits no force row level security;
  if exists (select 1 from public.factures_meme_defaits) then
    raise exception '198-revenir : des « Ce sont deux factures différentes » ont déjà été dits : rien n''est retiré (à décider avec le propriétaire)' using errcode = 'P0001', detail = 'deja_utilise';
  end if;
  alter table public.factures_meme_defaits force row level security;
end $$;
drop view if exists public.v_factures_meme_confirmees;
drop function if exists public.factures_defaire_meme(uuid, uuid);
drop policy if exists factures_scans_defaits on public.factures_scans;
drop policy if exists factures_meme_confirmes_defaits on public.factures_meme_confirmes;
drop policy if exists lignes_facture_lues_defaites on public.lignes_facture_lues;
revoke update (archive_le) on public.lignes_facture_lues from porte;
drop trigger if exists ab_reflet_robot_seulement on public.lignes_facture_lues;
create trigger ab_reflet_robot_seulement before insert or update on public.lignes_facture_lues for each row execute function public.reflet_robot_seulement();
create or replace function public.lignes_facture_lues_verrou() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and new.facture_id <> old.facture_id then
    raise exception 'Une ligne ne change pas de facture';
  end if;
  -- 140 : la relecture par le code (relecture_code_remplacer_lignes) pose app.relecture_code = cette facture, le temps de remplacer ses lignes (local à la transaction).
  if public.statut_de_facture(new.facture_id) <> 'a_valider'
     and (nullif(current_setting('app.relecture_code', true), '') is distinct from new.facture_id::text or current_user <> 'robot_lecture') then
    raise exception 'Facture déjà décidée : ses lignes ne peuvent plus changer (% refusé)', tg_op using errcode = 'P0001', detail = 'facture_decidee_figee';
  end if;
  -- designation_normalisee et unite_normalisee sont des colonnes calculées : encore vides dans NEW à ce moment (déclencheur « before »),
  -- elles ne comptent pas dans la comparaison.
  if tg_op = 'UPDATE' and (new.archive_le is not distinct from old.archive_le
       or (to_jsonb(new) - '{archive_le,archive_par,modifie_le,modifie_par,designation_normalisee,unite_normalisee}'::text[]) <> (to_jsonb(old) - '{archive_le,archive_par,modifie_le,modifie_par,designation_normalisee,unite_normalisee}'::text[])) then
    raise exception 'Une ligne lue ne se modifie pas : on remplace les lignes (remplacer_lignes_facture)' using errcode = 'P0001', detail = 'ajout_seul';
  end if;
  if tg_op = 'INSERT' then
    new.source_nom := coalesce(nullif(btrim(coalesce(new.source_nom, '')), ''), 'lecture');
    new.source_ref := coalesce(nullif(btrim(coalesce(new.source_ref, '')), ''), coalesce(new.scan_id, new.facture_id)::text || '#' || new."position"::text);
  end if;
  return new;
end $$;
drop index if exists public.factures_meme_confirmes_une_par_saisie;
create unique index if not exists factures_meme_confirmes_une_par_saisie on public.factures_meme_confirmes (espace_id, manuelle_id);
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
