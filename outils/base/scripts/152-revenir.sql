-- 152-revenir : RETOUR ARRIÈRE de la migration 152 (l'agence trouvée par le logiciel, côté routine). Pas une migration ; joué par le test 152 (R3).
-- Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec une sauvegarde avant. Rejouable.
-- Ce qu'il fait : retire la vue factures_agence_trouvee et le repère agence_depot_suite() ; remet la porte proposer_agence_facture de 149, MOT POUR MOT (la preuve n'est plus
-- comparée, sa forme n'est plus liée à la raison). Le serveur répond alors « non installée » : la passe de la routine ne propose plus rien ; l'assistant reprend sa réponse d'avant.
-- Ce qu'il ne fait PAS : il ne supprime AUCUNE ligne. Les propositions déjà rangées par la passe (avec leur raison et leur preuve) restent dans propositions_ia ; aucune facture n'a
-- jamais reçu son agence par 152 (la passe ne l'écrit jamais).
-- Pour tout remettre : rejouer migrations/152_agence_depot_suite.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop view if exists public.factures_agence_trouvee;
drop function if exists public.agence_depot_suite();

-- La porte : corps de 149, mot pour mot (seulement si 149 est installée).
do $do$ begin
  if to_regprocedure('public.proposer_agence_facture(uuid, uuid, text, jsonb, text)') is null then return; end if;
  execute $porte$
create or replace function public.proposer_agence_facture(p_facture_id uuid, p_agence_id uuid, p_raison text, p_preuve jsonb, p_declencheur text default 'lecture')
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_statut text;
  v_four uuid;
  v_agence uuid;
  v_ag public.etablissements_fournisseur%rowtype;
  v_mode text;
  v_der_valeur text; v_der_raison text;
  v_id uuid;
  v_etat text; v_detail text;
  v_refus jsonb := jsonb_build_object('ecrite', false, 'proposition_id', null, 'agence_id', null);
begin
  -- La voie : SEULEMENT le robot des règles (personne ET « par où », posés par le serveur ; aucune entrée HTTP). L'écran, les assistants, n8n et les autres robots sont refusés.
  if public.par_ou_courant() is distinct from 'robot:regles' or public.utilisateur_courant() is distinct from 'robot:regles' then
    return v_refus || jsonb_build_object('refus', 'voie_refusee');
  end if;
  if p_declencheur is null or p_declencheur not in ('lecture', 'relecture', 'rattrapage') then
    return v_refus || jsonb_build_object('refus', 'declencheur_invalide');
  end if;
  -- La raison et l'agence vont ensemble : une raison « trouvée » porte une agence, une abstention n'en porte pas.
  if p_raison is null
     or not ((p_raison in ('depot_une_agence', 'siret_secours') and p_agence_id is not null)
             or (p_raison in ('depot_plusieurs_agences', 'depot_sans_agence', 'agences_sans_ville', 'pas_de_depot_ni_siret', 'siret_plusieurs_villes', 'fournisseur_sans_agence')
                 and p_agence_id is null)) then
    return v_refus || jsonb_build_object('refus', 'raison_invalide');
  end if;
  -- La preuve : nulle, ou un objet borné aux clés connues (texte imprimé de 300 caractères au plus ; regle = 1, 2 ou 3).
  if p_preuve is not null and (jsonb_typeof(p_preuve) <> 'object' or octet_length(p_preuve::text) > 1200
       or exists (select 1 from jsonb_each(p_preuve) x
                   where x.key <> all (array['code_postal', 'ville', 'adresse', 'regle', 'siret'])
                      or (x.key = 'regle' and not (jsonb_typeof(x.value) = 'number' and x.value::text in ('1', '2', '3')))
                      or (x.key <> 'regle' and not (jsonb_typeof(x.value) = 'null' or (jsonb_typeof(x.value) = 'string' and char_length(x.value #>> '{}') <= 300))))) then
    return v_refus || jsonb_build_object('refus', 'preuve_invalide');
  end if;

  -- Le verrou de la facture (même clé que les cases de 104), puis son état (une facture d'un autre espace est invisible : introuvable).
  perform pg_advisory_xact_lock(hashtextextended('propositions_ia|' || coalesce(public.espace_courant(), '') || '|' || coalesce(p_facture_id::text, ''), 0));
  perform 1 from public.factures_identite i where i.id = p_facture_id for share;
  if not found then
    return v_refus || jsonb_build_object('refus', 'facture_introuvable');
  end if;
  v_statut := public.statut_facture_ia(p_facture_id);
  if v_statut = 'refusee' then
    return v_refus || jsonb_build_object('refus', 'facture_rejetee');
  end if;
  -- Une personne a déjà choisi l'agence : aujourd'hui, cela veut dire « la facture compte » (statut acceptee). Le logiciel n'y touche jamais.
  if v_statut = 'acceptee' then
    return v_refus || jsonb_build_object('refus', 'deja_choisie_par_une_personne');
  end if;

  v_four := public.fournisseur_facture_ia(p_facture_id);
  if p_agence_id is not null then
    -- Une agence fusionnée : sa cible (comme agenceEffective) ; la cible doit être active et du fournisseur de la facture.
    select coalesce(e.fusionne_dans, e.id) into v_agence from public.etablissements_fournisseur e where e.id = p_agence_id;
    if v_agence is null then
      return v_refus || jsonb_build_object('refus', 'agence_introuvable');
    end if;
    select * into v_ag from public.etablissements_fournisseur e where e.id = v_agence;
    if not found then
      return v_refus || jsonb_build_object('refus', 'agence_introuvable');
    end if;
    if not v_ag.actif or v_ag.fusionne_dans is not null then
      return v_refus || jsonb_build_object('refus', 'agence_inactive');
    end if;
    if v_four is null or v_ag.fournisseur_id <> v_four then
      return v_refus || jsonb_build_object('refus', 'agence_autre_fournisseur');
    end if;
  end if;

  -- Les cases attendues de la facture : posées ici si elles manquent (même porte que l'arrivée et le rattrapage, 104 ; seulement une facture « à traiter »).
  if not exists (select 1 from public.propositions_ia p where p.module = 'achatsfactures' and p.objet_type = 'facture' and p.objet_cle = p_facture_id::text and p.case_code = 'agence') then
    perform public.assurer_cases_facture(p_facture_id, case when p_declencheur = 'rattrapage' then 'rattrapage' else 'arrivee' end);
  end if;
  select p.valeur_proposee, p.raison into v_der_valeur, v_der_raison from public.propositions_ia p
   where p.module = 'achatsfactures' and p.objet_type = 'facture' and p.objet_cle = p_facture_id::text and p.case_code = 'agence'
   order by p.ordre desc limit 1;
  if not found then
    return v_refus || jsonb_build_object('refus', 'case_non_attendue');
  end if;
  -- Même valeur et même raison que la dernière proposition : rien de plus (aucun doublon à chaque passage ; une fiche ouverte n'est pas dérangée).
  if v_der_valeur is not distinct from v_agence::text and v_der_raison is not distinct from p_raison then
    return jsonb_build_object('ecrite', false, 'refus', 'meme_proposition', 'proposition_id', null, 'agence_id', v_agence);
  end if;

  -- Le réglage de l'IA du fournisseur pour la case agence (088), lu et rangé : la proposition est faite dans tous les modes (c'est une lecture, pas une décision).
  v_mode := coalesce((select r.mode from public.reglages_ia r where r.module = 'achatsfactures' and r.case_code = 'agence' and r.cible_type = 'fournisseur'
                        and r.cible_cle = v_four::text order by r.ordre desc limit 1), 'manuel');
  begin
    perform set_config('app.proposer_agence_ia', p_facture_id::text, true);
    insert into public.propositions_ia (module, case_code, objet_type, objet_cle, valeur_proposee, mode_lu, declencheur, pause_raison, raison, preuve)
    values ('achatsfactures', 'agence', 'facture', p_facture_id::text, v_agence::text, v_mode, p_declencheur, null, p_raison, p_preuve)
    returning id into v_id;
    perform set_config('app.proposer_agence_ia', '', true);
  exception when others then
    get stacked diagnostics v_etat = returned_sqlstate, v_detail = pg_exception_detail;
    perform set_config('app.proposer_agence_ia', '', true);
    -- Interblocage, annulation, délai dépassé, verrou indisponible : rendus tels quels (le passage suivant recommence) ; jamais avalés.
    if v_etat in ('40001', '40P01', '57014', '55P03', '25P02') then raise; end if;
    -- Un refus nommé de la base (proposition_figee, case_non_attendue… de 104) : rendu par son code, jamais l'erreur brute.
    if v_etat = 'P0001' and coalesce(v_detail, '') ~ '^[a-z_]{1,60}$' then
      return v_refus || jsonb_build_object('refus', v_detail);
    end if;
    raise;
  end;
  return jsonb_build_object('ecrite', true, 'refus', null, 'proposition_id', v_id, 'agence_id', v_agence);
end $$;
$porte$;
  execute $c$comment on function public.proposer_agence_facture(uuid, uuid, text, jsonb, text) is 'Range l''agence trouvée par le logiciel pour une facture « à traiter » (ou la raison de ne pas l''avoir remplie), avec ce qu''il a lu, dans propositions_ia (case agence). Robot des règles seulement. N''écrit ni l''agence de la facture ni une décision ; jamais sur une facture qui compte déjà ou rejetée. Une nouvelle ligne seulement si la valeur ou la raison change. Rend { ecrite, refus, proposition_id, agence_id }.';$c$;
  execute 'revoke all on function public.proposer_agence_facture(uuid, uuid, text, jsonb, text) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture';
  execute 'grant execute on function public.proposer_agence_facture(uuid, uuid, text, jsonb, text) to porte';
end $do$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
