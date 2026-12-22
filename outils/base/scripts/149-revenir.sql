-- 149-revenir : RETOUR ARRIÈRE de la migration 149 (l'agence trouvée par le logiciel d'après le dépôt). Pas une migration ; joué par le test 149 (R3).
-- Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec une sauvegarde avant. Rejouable : chaque étape vérifie
-- l'existence de ce qu'elle retire.
-- Ce qu'il fait : retire la porte proposer_agence_facture, la garde de la raison (déclencheur et fonction), la fonction creer_agence_avec_code_postal et les trois contraintes de 149 ;
-- remet modifier_agence de 021, MOT POUR MOT (la clé code_postal y est de nouveau refusée). Le serveur répond alors « pas encore installé » et la création d'une agence reprend
-- l'ancien chemin (sans code postal).
-- Ce qu'il ne fait PAS : il ne supprime AUCUNE ligne ni AUCUNE colonne. Les propositions déjà rangées (avec leur raison et leur preuve) et les codes postaux déjà posés restent
-- (colonnes etablissements_fournisseur.code_postal, propositions_ia.raison et propositions_ia.preuve gardées, sans contrainte) ; aucune facture n'a jamais reçu son agence par 149.
-- Pour tout remettre : rejouer migrations/149_agence_par_le_depot.sql (rejouable).
-- (La remise des agences d'avant après une reprise de choix de personnes, § 6 point 4 du brief, n'est PAS ici : elle viendra avec la reprise, PR AD3.)
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$
begin
  if to_regclass('public.propositions_ia') is not null then
    drop trigger if exists bb_propositions_ia_raison_garde on public.propositions_ia;
    alter table public.propositions_ia drop constraint if exists propositions_ia_raison_liste;
    alter table public.propositions_ia drop constraint if exists propositions_ia_preuve_liste;
  end if;
  if to_regclass('public.etablissements_fournisseur') is not null then
    alter table public.etablissements_fournisseur drop constraint if exists etablissements_fournisseur_code_postal_liste;
  end if;
  drop function if exists public.propositions_ia_raison_garde();
  drop function if exists public.proposer_agence_facture(uuid, uuid, text, jsonb, text);
  drop function if exists public.creer_agence_avec_code_postal(text, text, text, text, text, text, text, uuid);
end $$;

-- modifier_agence : corps de 021, mot pour mot.
create or replace function public.modifier_agence(p_id uuid, p_champs jsonb, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare
  v_avant public.etablissements_fournisseur%rowtype;
  v_siren text;
  v_inconnue text;
  v_nom text;
  v_ville text;
  v_siret text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Agence : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' then
    raise exception 'Agence : un objet JSON est attendu' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  select k into v_inconnue from jsonb_object_keys(p_champs) k where k <> all (array['nom_agence', 'ville', 'siret']) order by k limit 1;
  if v_inconnue is not null then
    raise exception 'Agence : ce champ ne se modifie pas ici (%)', v_inconnue using errcode = 'P0001', detail = 'champ_non_modifiable';
  end if;
  if exists (select 1 from jsonb_each(p_champs) x where jsonb_typeof(x.value) not in ('string', 'null')) then
    raise exception 'Agence : chaque champ doit être un texte' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  select * into v_avant from public.etablissements_fournisseur e where e.id = p_id for update;
  if not found then
    raise exception 'Agence introuvable' using errcode = 'P0001', detail = 'agence_introuvable';
  end if;
  if not v_avant.actif or v_avant.fusionne_dans is not null then
    raise exception 'Cette agence n''est plus active' using errcode = 'P0001', detail = 'agence_inactive';
  end if;
  select f.siren into v_siren from public.fournisseurs f where f.id = v_avant.fournisseur_id;
  -- Même verrou que creer_agence_et_fournisseur (005) quand le fournisseur a un SIREN : une création et une modification ne se croisent pas.
  perform pg_advisory_xact_lock(hashtextextended('fournisseur:' || public.espace_obligatoire() || ':' || coalesce(v_siren, 'id:' || v_avant.fournisseur_id::text), 0));
  v_nom := v_avant.nom_agence;
  v_ville := v_avant.ville;
  v_siret := v_avant.siret;
  if p_champs ? 'nom_agence' then v_nom := nullif(btrim(regexp_replace(coalesce(p_champs ->> 'nom_agence', ''), '\s+', ' ', 'g')), ''); end if;
  if p_champs ? 'ville' then v_ville := nullif(btrim(regexp_replace(coalesce(p_champs ->> 'ville', ''), '\s+', ' ', 'g')), ''); end if;
  if char_length(coalesce(v_nom, '')) > 200 or char_length(coalesce(v_ville, '')) > 200 then
    raise exception 'Agence : texte trop long (200 caractères au plus)' using errcode = 'P0001', detail = 'texte_trop_long';
  end if;
  if p_champs ? 'siret' then
    v_siret := public.controler_siret_agence(p_champs ->> 'siret', v_siren);
    -- Un SIRET déjà rempli ne change plus (même refus que la garde cle_metier_garde de 020, dit AVANT d'écrire).
    if v_avant.siret is not null and v_siret is distinct from v_avant.siret then
      raise exception 'Ce champ ne change plus après sa création.' using errcode = 'P0001', detail = 'cle_metier_figee', hint = 'etablissements_fournisseur.siret';
    end if;
  end if;
  if v_siret is null and v_nom is null then
    raise exception 'Sans SIRET, le nom de l''agence est obligatoire' using errcode = 'P0001', detail = 'agence_non_identifiable';
  end if;
  if v_nom is not distinct from v_avant.nom_agence and v_ville is not distinct from v_avant.ville and v_siret is not distinct from v_avant.siret then
    return;   -- rien de changé : rien d'écrit
  end if;
  if public.agence_en_double(v_avant.fournisseur_id, case when v_siret is distinct from v_avant.siret then v_siret end,
                             case when v_nom is distinct from v_avant.nom_agence or v_ville is distinct from v_avant.ville then v_nom end, v_ville, p_id) then
    raise exception 'Cette agence existe déjà' using errcode = 'P0001', detail = 'agence_en_double';
  end if;
  begin
    update public.etablissements_fournisseur set nom_agence = v_nom, ville = v_ville, siret = v_siret where id = p_id;
  exception when unique_violation then
    raise exception 'Cette agence existe déjà' using errcode = 'P0001', detail = 'agence_en_double';
  end;
  perform public.journaliser_modification('etablissements_fournisseur', p_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('nom_agence', v_avant.nom_agence, 'ville', v_avant.ville, 'siret', v_avant.siret),
    jsonb_build_object('nom_agence', v_nom, 'ville', v_ville, 'siret', v_siret));
end $$;
revoke all on function public.modifier_agence(uuid, jsonb, text, uuid) from public, indicateurs;
grant execute on function public.modifier_agence(uuid, jsonb, text, uuid) to porte, robot_reflets;
do $$ begin raise notice '149-revenir : porte, garde, création avec code postal et contraintes retirées ; modifier_agence de 021 remise ; aucune ligne ni colonne supprimée'; end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
