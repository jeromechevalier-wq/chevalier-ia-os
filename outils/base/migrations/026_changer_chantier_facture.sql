-- 026 : changer le chantier d'une facture DÉJÀ reliée, sans la rouvrir (Achats, A32, demande de Jérôme du 29/11/2026).
-- Numéro 026 : 024 est pris par la PR « IBAN suspect » (819) et 025 par la PR « code chantier » (A40), toutes deux ouvertes le 29/11/2026.
--
-- Avant : relier_facture_chantier (005) refuse une facture qui a déjà un chantier (facture_deja_reliee) et le garde-fou de la table
-- (factures_identite_garde, 004) n'ouvre le chantier d'une facture décidée QUE s'il est encore vide. Pour changer de chantier, il fallait
-- rouvrir la facture puis l'accepter de nouveau (la décision, l'agence et le chantier repartaient de zéro).
-- Après : changer_chantier_facture(facture, nouveau chantier, qui, qui_id) remplace le chantier d'une facture ACCEPTÉE, non archivée,
-- déjà reliée. Rien d'autre ne bouge : ni la décision (statut, décideur, date), ni l'agence, ni les lignes. relier_facture_chantier ne
-- change pas (une facture sans chantier se relie toujours par lui).
--
-- Ce que fait ce fichier :
--   1. factures_identite_garde (004) : même règle, plus UNE ouverture : le réglage de transaction app.changement_chantier_facture = l'id
--      de la facture laisse passer le changement d'un chantier déjà posé vers un AUTRE chantier non vide (jamais vers « aucun chantier »).
--      Ce réglage n'est posé que par changer_chantier_facture, et remis à vide juste après l'écriture (comme app.lien_chantier_facture).
--   2. changer_chantier_facture : refus avec errcode P0001 et un code dans « detail » : qui_obligatoire, chantier_obligatoire,
--      facture_introuvable (une facture d'un autre espace est invisible), liaison_facture_non_acceptee, liaison_facture_archivee,
--      facture_sans_chantier (rien à changer : la relier), meme_chantier, chantier_introuvable, chantier_termine, chantier_suspendu,
--      chantier_archive. Le journal métier note l'ancien chantier (« avant ») et le nouveau (« après ») et la personne ; « par où » est
--      rempli par la base (012, app.par_ou posé par la porte). Action du journal : « relier_chantier », déjà dans la liste fermée des
--      actions (009) : un « avant » NON vide la distingue d'une première liaison (avant vide). Pas de nouvelle action, donc la liste fermée
--      et ses contraintes ne bougent pas.
--   3. Droits : la fonction au rôle porte SEULEMENT (une personne, par l'écran ou l'assistant). Jamais robot_reflets : n8n ne change pas
--      le chantier d'une facture (son comportement ne change pas). Le « revoke … from robot_reflets » est joué APRÈS 007 (qui redonne
--      « exécuter » sur toutes les fonctions à chaque rejeu) : il tient.
-- Aucune table ni colonne nouvelle. Aucune ligne d'un espace n'est réécrite.
-- Application sur la vraie base : avec le compte propriétaire des tables (le même que 001-025), en une transaction, après 023.
-- Rejouable (create or replace). Tout rejeu des migrations va jusqu'à la DERNIÈRE (le rejeu de 004 remet l'ancien garde-fou ; celui de 026 le rouvre).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.relier_facture_chantier(uuid, uuid, text, uuid)') is null or to_regprocedure('public.journaliser_modification(text, uuid, text, text, uuid, jsonb, jsonb)') is null then
    raise exception '026 demande les migrations 001 et 005';
  end if;
  if to_regprocedure('public.fermer_voie_n8n()') is null then
    raise exception '026 demande la migration 023';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le garde-fou de l'identité d'une facture (004), avec le changement de chantier
create or replace function public.factures_identite_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_statut public.statut_facture := public.statut_de_facture(old.id); v_lien boolean;
begin
  -- relier_facture_chantier : seulement pour poser un chantier sur une facture qui n'en a pas (comme la vue).
  -- changer_chantier_facture (026) : seulement pour remplacer un chantier déjà posé par un autre chantier (jamais pour le retirer).
  v_lien := (coalesce(nullif(current_setting('app.lien_chantier_facture', true), ''), '') = old.id::text and old.chantier_id is null)
         or (coalesce(nullif(current_setting('app.changement_chantier_facture', true), ''), '') = old.id::text
             and old.chantier_id is not null and new.chantier_id is not null);
  if v_statut <> 'a_valider' then
    if (new.fournisseur_siren, new.numero_normalise, new.fournisseur_id, new.etablissement_id)
       is distinct from (old.fournisseur_siren, old.numero_normalise, old.fournisseur_id, old.etablissement_id)
       or (new.chantier_id is distinct from old.chantier_id and not v_lien) then
      raise exception 'Facture déjà décidée : son identité (fournisseur, numéro, agence, chantier) ne change plus (la réouverture passe par rouvrir_facture)'
        using errcode = 'P0001', detail = 'facture_decidee_figee';
    end if;
  elsif new.archive_le is distinct from old.archive_le then
    raise exception 'Archivage refusé : seule une facture déjà acceptée ou refusée peut être archivée'
      using errcode = 'P0001', detail = 'archivage_facture_non_decidee';
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ 2. Changer le chantier d'une facture déjà reliée
create or replace function public.changer_chantier_facture(p_facture_id uuid, p_chantier_id uuid, p_qui text, p_qui_id uuid default null)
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
  update public.factures_identite set chantier_id = p_chantier_id where id = p_facture_id and chantier_id = v_f.chantier_id;
  get diagnostics v_n = row_count;
  perform set_config('app.changement_chantier_facture', '', true);
  if v_n <> 1 then
    raise exception 'Facture introuvable : %', p_facture_id using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  perform public.journaliser_modification('factures', p_facture_id, 'relier_chantier', p_qui, p_qui_id,
    jsonb_build_object('chantier_id', v_f.chantier_id), jsonb_build_object('chantier_id', p_chantier_id));
end $$;

-- ------------------------------------------------------------------ 3. Droits : la personne (rôle porte) seulement
do $$ begin
  execute 'revoke all on function public.changer_chantier_facture(uuid, uuid, text, uuid) from public, indicateurs, robot_reflets';
  execute 'grant execute on function public.changer_chantier_facture(uuid, uuid, text, uuid) to porte';
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
