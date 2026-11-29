-- 034 : changer le chantier d'une facture refuse un « ancien chantier » périmé (Achats, A66, 30/11/2026).
-- Numéro 034 : 030, 031, 032 et 033 sont réservés par des PR ouvertes le 30/11/2026 (A57, A59 + A60, A65, A71).
--
-- Avant (026) : changer_chantier_facture(facture, nouveau chantier, qui, qui_id) remplaçait le chantier en base, quel qu'il soit. L'écran montre
-- « Ancien chantier » tel qu'il l'a lu ; si quelqu'un d'autre (un autre onglet, l'assistant) avait changé le chantier entre-temps, la personne croyait
-- déplacer la facture du chantier A alors qu'elle était déjà sur B, et rien ne le lui disait.
-- Après : changer_chantier_facture(facture, ANCIEN chantier attendu, nouveau chantier, qui, qui_id). L'ancien chantier attendu est OBLIGATOIRE
-- (aucune valeur par défaut : un ancien appelant échoue au lieu de sauter le contrôle). La facture est verrouillée comme avant ; si son chantier
-- n'est plus celui attendu, refus (errcode P0001, detail chantier_a_change), rien n'est écrit (ni la facture, ni le journal).
--
-- Ce que fait ce fichier :
--   1. Supprime l'ancienne signature (uuid, uuid, text, uuid) de 026 et crée la nouvelle (uuid, uuid, uuid, text, uuid). Mêmes refus que 026, plus :
--      ancien_chantier_obligatoire (ancien chantier absent ou null) et chantier_a_change (le chantier de la facture n'est plus celui attendu).
--      Ordre des contrôles : qui, nouveau chantier, ancien chantier (forme) ; puis la facture verrouillée : introuvable, pas acceptée, archivée,
--      sans chantier ; puis chantier_a_change ; puis meme_chantier et les règles du nouveau chantier (comme 026).
--      Le garde-fou de la table (factures_identite_garde, 026) ne change pas.
--   2. Droits : EXACTEMENT comme 026 : rôle porte seulement (une personne, par l'écran ou l'assistant), jamais robot_reflets, indicateurs ni public.
--      Le « revoke … from robot_reflets » est joué APRÈS 007 (qui redonne « exécuter » sur toutes les fonctions à chaque rejeu) : il tient.
-- Aucune table ni colonne nouvelle. Aucune ligne d'un espace n'est réécrite. Le journal garde l'action « relier_chantier » (avant / après) de 026.
-- Application sur la vraie base : avec le compte propriétaire des tables (le même que 001-033), en une transaction, après 033 (au plus tôt après 026).
-- Rejouable (drop if exists, create or replace). Tout rejeu des migrations va jusqu'à la DERNIÈRE : le rejeu de 026 recrée l'ancienne signature,
-- celui de 034 la supprime de nouveau.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.factures_identite_garde()') is null or to_regprocedure('public.journaliser_modification(text, uuid, text, text, uuid, jsonb, jsonb)') is null then
    raise exception '034 demande les migrations 001 et 004';
  end if;
  if to_regprocedure('public.changer_chantier_facture(uuid, uuid, text, uuid)') is null
     and to_regprocedure('public.changer_chantier_facture(uuid, uuid, uuid, text, uuid)') is null then
    raise exception '034 demande la migration 026';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. L'ancienne signature disparaît, la nouvelle exige l'ancien chantier attendu
drop function if exists public.changer_chantier_facture(uuid, uuid, text, uuid);

create or replace function public.changer_chantier_facture(p_facture_id uuid, p_ancien_chantier_id uuid, p_chantier_id uuid, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_f public.factures%rowtype; v_ch_statut public.statut_chantier; v_ch_archive boolean; v_n integer;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Changement de chantier : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_chantier_id is null then
    raise exception 'Changement de chantier refusé : choisis un chantier' using errcode = 'P0001', detail = 'chantier_obligatoire';
  end if;
  if p_ancien_chantier_id is null then
    raise exception 'Changement de chantier refusé : le chantier actuel de la facture, lu juste avant, est obligatoire' using errcode = 'P0001', detail = 'ancien_chantier_obligatoire';
  end if;
  -- La facture : verrouillée, visible dans CET espace (une facture d'un autre espace est invisible : introuvable).
  perform 1 from public.factures_identite where id = p_facture_id for update;
  select * into v_f from public.factures f where f.id = p_facture_id;
  if not found then
    raise exception 'Facture introuvable : %', p_facture_id using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if v_f.statut <> 'acceptee' then
    raise exception 'Changement de chantier refusé : seule une facture acceptée a un chantier' using errcode = 'P0001', detail = 'liaison_facture_non_acceptee';
  end if;
  if v_f.archivee_le is not null then
    raise exception 'Changement de chantier refusé : la facture est archivée, sors-la d''abord des archives' using errcode = 'P0001', detail = 'liaison_facture_archivee';
  end if;
  if v_f.chantier_id is null then
    raise exception 'Changement de chantier refusé : la facture n''a pas encore de chantier (relie-la)' using errcode = 'P0001', detail = 'facture_sans_chantier';
  end if;
  -- A66 : le chantier lu par l'appelant doit être celui de la base (facture verrouillée : il ne peut plus changer jusqu'à la fin de la transaction).
  if v_f.chantier_id <> p_ancien_chantier_id then
    raise exception 'Le chantier de cette facture a changé entre-temps : relis la facture avant de la déplacer.' using errcode = 'P0001', detail = 'chantier_a_change';
  end if;
  if v_f.chantier_id = p_chantier_id then
    raise exception 'Changement de chantier refusé : c''est déjà le chantier de cette facture' using errcode = 'P0001', detail = 'meme_chantier';
  end if;
  -- Le nouveau chantier : visible dans CET espace, ni terminé, ni suspendu, ni archivé (mêmes règles que relier_facture_chantier).
  select c.statut, c.archive into v_ch_statut, v_ch_archive from public.chantiers c where c.id = p_chantier_id for share;
  if not found then
    raise exception 'Changement de chantier refusé : ce chantier n''existe pas' using errcode = 'P0001', detail = 'chantier_introuvable';
  end if;
  if v_ch_statut = 'termine' then
    raise exception 'Changement de chantier refusé : le chantier est terminé' using errcode = 'P0001', detail = 'chantier_termine';
  elsif v_ch_statut = 'suspendu' then
    raise exception 'Changement de chantier refusé : le chantier est suspendu' using errcode = 'P0001', detail = 'chantier_suspendu';
  end if;
  if v_ch_archive then
    raise exception 'Changement de chantier refusé : le chantier est archivé' using errcode = 'P0001', detail = 'chantier_archive';
  end if;
  -- Seul le chantier change (la table, pas la vue : la décision, l'agence et les lignes ne sont pas touchées).
  perform set_config('app.changement_chantier_facture', p_facture_id::text, true);
  update public.factures_identite set chantier_id = p_chantier_id where id = p_facture_id and chantier_id = p_ancien_chantier_id;
  get diagnostics v_n = row_count;
  perform set_config('app.changement_chantier_facture', '', true);
  if v_n <> 1 then
    raise exception 'Le chantier de cette facture a changé entre-temps : relis la facture avant de la déplacer.' using errcode = 'P0001', detail = 'chantier_a_change';
  end if;
  perform public.journaliser_modification('factures', p_facture_id, 'relier_chantier', p_qui, p_qui_id,
    jsonb_build_object('chantier_id', v_f.chantier_id), jsonb_build_object('chantier_id', p_chantier_id));
end $$;

-- ------------------------------------------------------------------ 2. Droits : la personne (rôle porte) seulement, comme 026
do $$ begin
  execute 'revoke all on function public.changer_chantier_facture(uuid, uuid, uuid, text, uuid) from public, indicateurs, robot_reflets';
  execute 'grant execute on function public.changer_chantier_facture(uuid, uuid, uuid, text, uuid) to porte';
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
