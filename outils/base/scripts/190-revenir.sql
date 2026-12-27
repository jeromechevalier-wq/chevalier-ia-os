-- 190 : RETOUR ARRIÈRE (pas une migration ; joué par le test 190). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les liens retenus et leurs verdicts restent en base, fermés.
--   affecter_facture redevient celle de 100, mot pour mot : les choix passent, plus rien ne s'apprend. L'écran retrouve l'étape sans suggestion de catégorie, la carte des Réglages disparaît.
--   ORDRE : APRÈS 197-revenir et 225-revenir ; AVANT 178-revenir, 177-revenir et 100-revenir. Un rejeu de 007 redonne les vues à `porte` : rejouer ce script. Pour tout remettre : migrations/190_memoire_categories.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regprocedure('public.valider_categories_auto(integer)') is not null then raise exception '190-revenir : jouer d''abord 197-revenir (la migration 197 est installée)'; end if;
  if to_regprocedure('public.retenir_pas_de_bl(uuid, uuid, text)') is not null then raise exception '190-revenir : jouer d''abord 225-revenir (la migration 225 est installée)'; end if;
  if to_regclass('public.carnet_categories') is null then raise exception '190-revenir : la migration 190 n''est pas installée'; end if;
end $$;
revoke all on public.carnet_categories, public.carnet_categories_verdicts, public.v_categories_facture, public.v_carnet_categories from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke all on function public.cle_article_lu(uuid, text, text), public.validations_de_suite_categorie(uuid), public.categories_de_facture(uuid), public.carnet_categories_noter(uuid, uuid, uuid, text),
  public.carnet_categories_retenir(uuid, uuid, uuid, text, boolean), public.retenir_categorie_du_geste(uuid, text, text, uuid, text, text), public.regler_mode_categorie(uuid, text, text),
  public.supprimer_lien_categorie(uuid) from public, porte;
-- Le corps de 100, mot pour mot (create or replace garde ses droits).
create or replace function public.affecter_facture(p_facture_id uuid, p_question text, p_niveau text, p_bon_numero text, p_ligne_id uuid, p_ligne_position integer,
  p_reponse text, p_chantier_id uuid, p_categorie text, p_parts jsonb, p_ordre_vu bigint, p_chantier_id_vu uuid, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := btrim(coalesce(p_qui, ''));
  v_par_ou text := public.par_ou_courant();
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_bon text := nullif(btrim(coalesce(p_bon_numero, '')), '');
  v_i record; v_statut text; v_cur record; v_quantite numeric; v_parts jsonb := null; v_part jsonb; v_somme numeric := 0; v_cles text[] := '{}'; v_cle text;
  v_ch uuid; v_ch_statut public.statut_chantier; v_ch_archive boolean; v_dessus jsonb; v_propre boolean; v_ecrit text; v_ordre bigint; v_id uuid;
  v_chantiers uuid[] := '{}'; v_lignes uuid[] := null;
begin
  -- Qui et par où : une personne, par l'écran ou son assistant ; jamais n8n ni un robot.
  if v_robot or coalesce(v_par_ou, '') not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt') then
    raise exception 'Une facture s''affecte par l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if not public.est_personne_valide(v_qui) or v_qui is distinct from public.utilisateur_courant() then
    raise exception 'Une facture est affectée par une personne (son adresse e-mail est obligatoire)' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  perform public.espace_obligatoire();
  perform 1 from public.factures_identite where id = p_facture_id for update;
  select i.id, i.chantier_id, i.archive_le into v_i from public.factures_identite i where i.id = p_facture_id;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  v_statut := public.statut_de_facture(p_facture_id)::text;
  if v_statut = 'refusee' then
    raise exception 'Cette facture est refusée : on ne l''affecte pas' using errcode = 'P0001', detail = 'facture_refusee';
  end if;
  if v_i.archive_le is not null then
    raise exception 'La facture est archivée, sors-la d''abord des archives' using errcode = 'P0001', detail = 'facture_archivee';
  end if;

  -- La forme de la demande (listes fermées et règles de la table). Le partage se pose sur une LIGNE seulement (celui de toute la facture n'existe pas encore).
  if p_question is null or p_question not in ('ou', 'quoi') or p_niveau is null or p_niveau not in ('facture', 'bon', 'ligne') or p_reponse is null
     or (p_question = 'quoi' and p_reponse not in ('categorie', 'comme_au_dessus', 'a_choisir'))
     or (p_question = 'ou' and p_reponse not in ('chantier', 'stock', 'aucun', 'partage', 'comme_au_dessus', 'a_choisir'))
     or (p_niveau = 'facture' and p_reponse = 'comme_au_dessus') or (p_niveau <> 'facture' and p_reponse = 'a_choisir') or (p_niveau <> 'ligne' and p_reponse = 'partage')
     or (p_niveau = 'facture' and (v_bon is not null or p_ligne_id is not null)) or (p_niveau = 'bon' and (v_bon is null or p_ligne_id is not null))
     or (p_niveau = 'ligne' and (p_ligne_id is null or v_bon is not null)) or char_length(coalesce(v_bon, '')) > 80
     or (p_reponse <> 'chantier' and p_chantier_id is not null) or (p_reponse = 'chantier' and p_chantier_id is null)
     or (p_reponse <> 'categorie' and p_categorie is not null) or (p_reponse = 'categorie' and p_categorie is null)
     or (p_reponse <> 'partage' and p_parts is not null) or (p_reponse = 'partage' and p_parts is null) then
    raise exception 'Cette réponse n''est pas permise à cet endroit' using errcode = 'P0001', detail = 'reponse_interdite';
  end if;

  -- La réponse courante de cet endroit (lue AVANT de vérifier qu'il existe : une réponse orpheline se remet sur « Comme au-dessus »).
  select a.ordre, a.reponse, a.chantier_id, a.categorie, a.parts, a.lignes_du_bon into v_cur from public.affectations_achats a
   where a.facture_id = p_facture_id and a.question = p_question and a.niveau = p_niveau
     and a.bon_numero is not distinct from v_bon and a.ligne_id is not distinct from (case when p_niveau = 'ligne' then p_ligne_id end)
   order by a.ordre desc limit 1;

  -- L'endroit existe encore. Un bon : les lignes en cours qu'il couvre maintenant (rangées avec la réponse). Exception : « Comme au-dessus » sur un endroit qui a une
  -- réponse courante passe même s'il n'existe plus (réponse orpheline, visible dans v_affectation_endroits) ; un bon garde alors les lignes de sa réponse courante.
  if p_niveau = 'bon' and p_reponse = 'comme_au_dessus' and v_cur.ordre is not null then
    v_lignes := v_cur.lignes_du_bon;
  elsif p_niveau = 'bon' then
    select array_agg(l.id order by l."position") into v_lignes
      from public.lignes_facture_detail l
     where l.facture_id = p_facture_id and not l.ajoutee_a_la_main
       and (select b.numero from public.bons_de_facture(p_facture_id) b where l."position" between b.premiere_ligne and b.derniere_ligne order by b.rang limit 1) = v_bon;
    if v_lignes is null then
      raise exception 'Ce bon de livraison n''est pas sur cette facture' using errcode = 'P0001', detail = 'bon_inconnu';
    end if;
  end if;
  if p_niveau = 'ligne' then
    select l.quantite into v_quantite from public.lignes_facture_detail l where l.id = p_ligne_id and l.facture_id = p_facture_id;
    if not found and not (p_reponse = 'comme_au_dessus' and v_cur.ordre is not null) then
      raise exception 'Cette ligne n''existe plus : recharge la page' using errcode = 'P0001', detail = 'ligne_inconnue';
    end if;
  end if;

  -- « A changé » : la dernière réponse de cet endroit n'est plus celle que l'appelant a lue ; ou le cadre « Chantier » a changé (toute la facture, « Où »).
  if v_cur.ordre is distinct from p_ordre_vu or (p_niveau = 'facture' and p_question = 'ou' and v_i.chantier_id is distinct from p_chantier_id_vu) then
    raise exception 'Cette facture vient de changer : recharge la page' using errcode = 'P0001', detail = 'a_change';
  end if;

  -- La catégorie.
  if p_reponse = 'categorie' and not (p_categorie = any (public.liste_categories_affectation())) then
    raise exception 'Cette catégorie n''existe pas' using errcode = 'P0001', detail = 'categorie_inconnue';
  end if;

  -- Le partage d'une ligne : forme, parts, somme ; normalisé ({ou, chantier_id, quantite}, nombres en numeric : 3 = 3.0).
  if p_reponse = 'partage' then
    if v_quantite is null or v_quantite <= 0 then
      raise exception 'Cette ligne n''a pas de quantité : elle ne peut pas se partager' using errcode = 'P0001', detail = 'ligne_sans_quantite';
    end if;
    if jsonb_typeof(p_parts) <> 'array' or jsonb_array_length(p_parts) > 20 then
      raise exception 'Cette réponse n''est pas permise à cet endroit' using errcode = 'P0001', detail = 'reponse_interdite';
    end if;
    if jsonb_array_length(p_parts) < 2 then
      raise exception 'Le partage doit compter au moins 2 parts' using errcode = 'P0001', detail = 'partage_incomplet';
    end if;
    v_parts := '[]'::jsonb;
    for v_part in select e.v from jsonb_array_elements(p_parts) e(v) loop
      if jsonb_typeof(v_part) <> 'object' or coalesce(v_part ->> 'ou', '') not in ('chantier', 'stock', 'aucun')
         or ((v_part ->> 'ou') = 'chantier') <> (nullif(v_part ->> 'chantier_id', '') is not null)
         or (nullif(v_part ->> 'chantier_id', '') is not null and (v_part ->> 'chantier_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
         or exists (select 1 from jsonb_object_keys(v_part) k where k not in ('ou', 'chantier_id', 'quantite')) then
        raise exception 'Cette réponse n''est pas permise à cet endroit' using errcode = 'P0001', detail = 'reponse_interdite';
      end if;
      if jsonb_typeof(v_part -> 'quantite') is distinct from 'number' or (v_part ->> 'quantite')::numeric <= 0 then
        raise exception 'Chaque part doit être plus grande que 0' using errcode = 'P0001', detail = 'partage_incomplet';
      end if;
      -- Une même destination (le même chantier, ou Stock, ou Aucun chantier) n'a qu'une part.
      v_cle := (v_part ->> 'ou') || ':' || coalesce(lower(v_part ->> 'chantier_id'), '');
      if v_cle = any (v_cles) then
        raise exception 'Le même chantier ne peut pas avoir deux parts' using errcode = 'P0001', detail = 'part_en_double';
      end if;
      v_cles := v_cles || v_cle;
      v_somme := v_somme + (v_part ->> 'quantite')::numeric;
      if (v_part ->> 'ou') = 'chantier' then v_chantiers := v_chantiers || (v_part ->> 'chantier_id')::uuid; end if;
      v_parts := v_parts || jsonb_build_array(jsonb_build_object('ou', v_part ->> 'ou', 'chantier_id', nullif(v_part ->> 'chantier_id', '')::uuid,
                                                                 'quantite', (v_part ->> 'quantite')::numeric));
    end loop;
    if abs(v_somme - v_quantite) > 0.001 then
      raise exception 'Le partage doit faire le total exact' using errcode = 'P0001', detail = 'partage_incomplet';
    end if;
  end if;
  if p_reponse = 'chantier' then v_chantiers := array[p_chantier_id]; end if;

  -- Les chantiers (même règle et mêmes codes que relier_facture_chantier, 005), pour la réponse et pour chaque part.
  foreach v_ch in array v_chantiers loop
    select c.statut, c.archive into v_ch_statut, v_ch_archive from public.chantiers c where c.id = v_ch for share;
    if not found then
      raise exception 'Ce chantier n''existe pas' using errcode = 'P0001', detail = 'chantier_introuvable';
    end if;
    if v_ch_statut = 'termine' then
      raise exception 'Le chantier est terminé' using errcode = 'P0001', detail = 'chantier_termine';
    elsif v_ch_statut = 'suspendu' then
      raise exception 'Le chantier est suspendu' using errcode = 'P0001', detail = 'chantier_suspendu';
    end if;
    if v_ch_archive then
      raise exception 'Le chantier est archivé' using errcode = 'P0001', detail = 'chantier_archive';
    end if;
  end loop;

  -- Déjà posé : la même réponse que la courante (parts comparées normalisées ; pour un bon, les mêmes lignes couvertes), ou « Comme au-dessus » sur un endroit qui suit
  -- déjà le dessus. Rien n'est écrit.
  v_propre := v_cur.ordre is not null and v_cur.reponse <> 'comme_au_dessus';
  if (v_cur.ordre is not null and v_cur.reponse = p_reponse and v_cur.chantier_id is not distinct from p_chantier_id and v_cur.categorie is not distinct from p_categorie
      and v_cur.parts is not distinct from v_parts and v_cur.lignes_du_bon is not distinct from v_lignes)
     or (p_reponse = 'comme_au_dessus' and not v_propre and (v_cur.ordre is null or v_cur.lignes_du_bon is not distinct from v_lignes)) then
    return jsonb_build_object('resultat', 'deja_pose', 'ordre', v_cur.ordre, 'reponse', coalesce(v_cur.reponse, p_reponse));
  end if;
  -- « Même valeur qu'au-dessus = pas d'exception » (bon et ligne) : sans réponse propre, rien n'est écrit ; avec une réponse propre, on écrit « Comme au-dessus ».
  v_ecrit := p_reponse;
  if p_niveau <> 'facture' and p_reponse not in ('comme_au_dessus', 'partage') then
    v_dessus := public.affectation_au_dessus(p_facture_id, p_question, p_niveau, p_ligne_id);
    if v_dessus ->> 'reponse' = p_reponse and (v_dessus ->> 'chantier_id')::uuid is not distinct from p_chantier_id and (v_dessus ->> 'categorie') is not distinct from p_categorie then
      if not v_propre then
        return jsonb_build_object('resultat', 'comme_au_dessus', 'ordre', v_cur.ordre, 'reponse', coalesce(v_cur.reponse, 'comme_au_dessus'));
      end if;
      v_ecrit := 'comme_au_dessus';
    end if;
  end if;

  begin
    perform set_config('app.affectation_fonction', '1', true);
    insert into public.affectations_achats (facture_id, question, niveau, bon_numero, ligne_id, ligne_position, lignes_du_bon, reponse, chantier_id, categorie, parts, origine)
    values (p_facture_id, p_question, p_niveau, v_bon, case when p_niveau = 'ligne' then p_ligne_id end, case when p_niveau = 'ligne' then p_ligne_position end, v_lignes,
            v_ecrit, case when v_ecrit = 'chantier' then p_chantier_id end, case when v_ecrit = 'categorie' then p_categorie end,
            case when v_ecrit = 'partage' then v_parts end, 'personne')
    returning id, ordre into v_id, v_ordre;
    perform set_config('app.affectation_fonction', '', true);
  exception when others then
    perform set_config('app.affectation_fonction', '', true);
    raise;
  end;
  -- Journal lisible, UNE ligne par geste, rangée sur la FACTURE (table « factures », la fiche : c'est elle qu'on relit) ; action « modification » (la liste fermée des
  -- actions de 009 n'a pas de mot « affectation »). Le socle note en plus la ligne ajoutée dans affectations_achats (zz_socle_journal).
  perform public.journaliser_modification('factures', p_facture_id, 'modification', v_qui, p_qui_id,
    jsonb_build_object('question', p_question, 'niveau', p_niveau, 'bon_numero', v_bon, 'ligne_id', case when p_niveau = 'ligne' then p_ligne_id end,
                       'reponse', v_cur.reponse, 'chantier_id', v_cur.chantier_id, 'categorie', v_cur.categorie, 'parts', v_cur.parts),
    jsonb_build_object('question', p_question, 'niveau', p_niveau, 'bon_numero', v_bon, 'ligne_id', case when p_niveau = 'ligne' then p_ligne_id end,
                       'reponse', v_ecrit, 'chantier_id', case when v_ecrit = 'chantier' then p_chantier_id end, 'categorie', case when v_ecrit = 'categorie' then p_categorie end,
                       'parts', case when v_ecrit = 'partage' then v_parts end, 'id', v_id));
  return jsonb_build_object('resultat', 'ecrit', 'ordre', v_ordre, 'reponse', v_ecrit);
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
