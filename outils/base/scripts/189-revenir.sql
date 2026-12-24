-- 189 : RETOUR ARRIÈRE (pas une migration ; joué par le test 189). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec une sauvegarde avant. Rejouable.
-- Remet MOT POUR MOT factures_saisir_main et factures_refuser_meme (121) et factures_compter (145), puis retire les deux fonctions de 189. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE :
-- une saisie qui compte le reste, avec son chantier et son agence.
-- ATTENTION : le verrou « une seule des deux factures compte » part aussi. Avant de le jouer, répondre aux questions « C'est la même facture ? » en attente.
-- Si 191 est installée : 191-revenir.sql D'ABORD (ce script s'arrête sinon). À jouer AVANT 121-revenir.sql ou 145-revenir.sql. Pour tout remettre : migrations/189_facture_main_compte.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regprocedure('public.scan_du_oui_a_lire(uuid)') is not null then
    raise exception 'La migration 191 est installée : jouer scripts/191-revenir.sql d''abord';
  end if;
end $$;
drop function if exists public.factures_saisir_main(uuid, numeric, date, uuid, numeric, uuid, uuid);
create or replace function public.factures_saisir_main(p_fournisseur_id uuid, p_montant_ttc numeric, p_date_facture date,
                                                       p_facture_id uuid default null, p_montant_ht numeric default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_nom text; v_siren text; v_id uuid; v_i public.factures_identite%rowtype;
  v_av text[] := array[]::text[];
  v_ids uuid[];
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Une facture se saisit à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_qui is null or not public.est_personne_valide(v_qui) then
    raise exception 'Cette saisie demande une personne connue de cet espace' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  -- Le fournisseur : de cet espace (la sécurité par ligne cache les autres) et pas archivé.
  select f.nom, f.siren into v_nom, v_siren from public.fournisseurs f where f.id = p_fournisseur_id and f.archive_le is null;
  if not found then
    raise exception 'Fournisseur introuvable ou archivé' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  if p_montant_ttc is null or p_montant_ttc <= 0 or p_montant_ttc >= 10000000000 or p_montant_ttc <> round(p_montant_ttc, 2) then
    raise exception 'Le montant doit être supérieur à zéro, avec au plus deux décimales' using errcode = 'P0001', detail = 'montant_invalide';
  end if;
  if p_montant_ht is not null and (p_montant_ht < 0 or p_montant_ht >= 10000000000 or p_montant_ht <> round(p_montant_ht, 2)) then
    raise exception 'Le montant hors taxes ne peut pas être négatif, avec au plus deux décimales' using errcode = 'P0001', detail = 'montant_ht_invalide';
  end if;
  if p_montant_ht is not null and p_montant_ht > p_montant_ttc then
    raise exception 'Le montant hors taxes ne peut pas dépasser le montant toutes taxes comprises' using errcode = 'P0001', detail = 'montant_ht_superieur_ttc';
  end if;
  if p_date_facture is null then
    raise exception 'La date de la facture est obligatoire' using errcode = 'P0001', detail = 'date_obligatoire';
  end if;
  if not isfinite(p_date_facture) or extract(year from p_date_facture) < 2000 or p_date_facture > current_date + 400 then
    raise exception 'Cette date ne paraît pas juste' using errcode = 'P0001', detail = 'date_invalide';
  end if;

  if p_facture_id is null then
    insert into public.factures_identite (fournisseur_id) values (p_fournisseur_id) returning id into v_id;
    perform public.assurer_cases_facture(v_id, 'arrivee');   -- les cases attendues de l'état (agence, chantier), comme une facture qui arrive
  else
    -- L'identité qu'un scan de PDF vient de créer, DANS CETTE TRANSACTION (le serveur insère le scan, puis appelle cette fonction) : jamais une facture déjà connue.
    select * into v_i from public.factures_identite i where i.id = p_facture_id for update;
    if not found then
      raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
    end if;
    if exists (select 1 from public.factures_a_la_main m where m.facture_id = p_facture_id) then
      raise exception 'Cette facture est déjà enregistrée à la main' using errcode = 'P0001', detail = 'deja_a_la_main';
    end if;
    if v_i.cree_le <> now() or v_i.fournisseur_id is not null or public.statut_de_facture(p_facture_id) <> 'a_valider' then
      raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
    end if;
    v_id := p_facture_id;
    update public.factures_identite set fournisseur_id = p_fournisseur_id where id = v_id;
    perform public.assurer_cases_facture(v_id, 'arrivee');
  end if;

  -- Les valeurs saisies, par les fonctions de correction (la voie est celle de l'appelant ; motif : une information du fournisseur, jamais une erreur de lecture de l'IA).
  perform public.corriger_champ(v_id, 'fournisseur', left(v_nom, 200), 'information_du_fournisseur');
  perform public.corriger_champ(v_id, 'date_facture', to_char(p_date_facture, 'YYYY-MM-DD'), 'information_du_fournisseur');
  perform public.corriger_champ(v_id, 'montant_ttc', p_montant_ttc::text, 'information_du_fournisseur');
  if p_montant_ht is not null then
    perform public.corriger_champ(v_id, 'montant_ht', p_montant_ht::text, 'information_du_fournisseur');
    perform public.corriger_champ(v_id, 'montant_tva', (p_montant_ttc - p_montant_ht)::text, 'information_du_fournisseur');   -- calculée ici, jamais saisie
  end if;

  perform set_config('app.facture_main_porte', '1', true);
  insert into public.factures_a_la_main (facture_id) values (v_id);
  perform set_config('app.facture_main_porte', '', true);

  -- Avertir sans bloquer : une autre facture du même fournisseur, du même TTC et de la même date (non rejetée, pas d'essai). Les identités du fournisseur d'abord (petit ensemble).
  v_ids := array(select i.id from public.factures_identite i
                  where i.id <> v_id
                    and (i.fournisseur_id = p_fournisseur_id
                         or i.etablissement_id in (select e.id from public.etablissements_fournisseur e where e.fournisseur_id = p_fournisseur_id)
                         or (v_siren is not null and i.fournisseur_siren = v_siren)));
  if exists (select 1 from public.factures f
              where f.id = any (v_ids) and f.montant_ttc = p_montant_ttc and f.date_facture = p_date_facture and f.statut <> 'refusee'
                and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id)) then
    v_av := array_append(v_av, 'doublon_probable');
  end if;
  return jsonb_build_object('ok', true, 'facture_id', v_id, 'avertissements', to_jsonb(v_av));
end $$;
create or replace function public.factures_refuser_meme(p_manuelle_id uuid, p_autre_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.utilisateur_courant();
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Ce choix se fait à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_qui is null or not public.est_personne_valide(v_qui) then
    raise exception 'Ce choix demande une personne connue de cet espace' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if not exists (select 1 from public.v_factures_meme_possible p where p.manuelle_id = p_manuelle_id and p.autre_id = p_autre_id) then
    raise exception 'Ces deux factures ne vont pas ensemble' using errcode = 'P0001', detail = 'couple_inconnu';
  end if;
  perform set_config('app.facture_main_porte', '1', true);
  insert into public.factures_meme_refus (manuelle_id, autre_id) values (p_manuelle_id, p_autre_id)
    on conflict (espace_id, manuelle_id, autre_id) do nothing;   -- double clic : le second passage rend « ok » aussi
  perform set_config('app.facture_main_porte', '', true);
  return jsonb_build_object('ok', true);
end $$;
create or replace function public.factures_compter(p_facture_id uuid, p_etablissement_id uuid, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_courant text := public.utilisateur_courant();
  v_qui text := btrim(coalesce(p_qui, ''));
  v_qui_id uuid;
  v_statut public.statut_facture;
  v_iban text; v_siren text;
  v_n integer; v_decision uuid;
  v_etat text; v_detail text;
begin
  -- La voie : l'écran ou l'assistant d'une personne ; jamais n8n ni un robot (liste POSITIVE, 121). La personne : celle de la séance (posée par la porte d'après le jeton).
  if not public.facture_main_voie_permise() then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'voie_refusee');
  end if;
  if v_courant is null or not public.est_personne_valide(v_courant) or (char_length(v_qui) > 0 and lower(v_qui) <> lower(v_courant)) then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'personne_obligatoire');
  end if;
  v_qui := v_courant;
  if not public.sans_validation_actif() then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'pas_allume');
  end if;

  -- Le verrou de la fiche, puis son état (une facture d'un autre espace est invisible : introuvable).
  perform 1 from public.factures_identite i where i.id = p_facture_id for update;
  if not found then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'facture_introuvable');
  end if;
  v_statut := public.statut_de_facture(p_facture_id);
  if v_statut = 'refusee' then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'facture_rejetee');
  end if;
  -- Elle compte déjà : rien d'écrit, même si l'agence demandée est une autre (changer l'agence d'une facture qui compte est un autre geste).
  if v_statut = 'acceptee' then
    return jsonb_build_object('comptee', true, 'deja', true, 'raison', null);
  end if;
  if p_etablissement_id is null then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'agence_a_choisir');
  end if;
  -- Une agence inconnue (ou d'un autre espace : invisible) : refus nommé, avant toute écriture (sinon la base répondrait par une erreur brute de clé étrangère).
  if not exists (select 1 from public.etablissements_fournisseur e where e.id = p_etablissement_id) then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'agence_introuvable');
  end if;
  -- LA ceinture de la base (même règle que decider_facture, 041, avec la trace d'aujourd'hui) : un IBAN déclaré faux pour un AUTRE fournisseur demande un acquittement
  -- EN VIGUEUR du point « iban » de cette facture (142).
  select f.iban_normalise, f.fournisseur_siren into v_iban, v_siren from public.factures f where f.id = p_facture_id;
  if v_iban is not null and public.iban_faux_ailleurs(v_iban, v_siren)
     and not exists (select 1 from public.v_factures_points_acquittes a where a.facture_id = p_facture_id and a.controle = 'iban') then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'iban_faux_ailleurs_non_acquitte');
  end if;

  v_qui_id := coalesce(p_qui_id, public.personne_id(v_qui));
  begin
    -- LA MÊME mise à jour de la vue que decider_facture (041) : le déclencheur factures_vue_modifier (074) vérifie l'agence (fusionnée : sa cible), pose le fournisseur,
    -- écrit la décision et rattache les lignes aux articles. Le chantier n'est pas touché. Jamais de motif ni d'alertes : la trace est le journal des acquittements (142).
    update public.factures set
      statut = 'acceptee', motif_refus = null, decide_par = v_qui, decide_par_id = v_qui_id,
      etablissement_id = p_etablissement_id,
      acceptee_malgre_alerte = false, alertes_a_la_decision = null, motif_acceptation = null
    where id = p_facture_id and statut = 'a_valider';
    get diagnostics v_n = row_count;
    if v_n <> 1 then
      raise exception 'Comptage impossible' using errcode = 'P0001', detail = 'comptage_impossible';
    end if;
    select d.id into v_decision from public.factures_decisions d
     where d.facture_id = p_facture_id and d.decision = 'accepter' order by d.rang desc limit 1;
    perform public.journaliser_modification('factures', p_facture_id, 'modification', v_qui, v_qui_id, null,
      jsonb_build_object('quoi', 'comptage', 'origine', 'agence', 'decision_id', v_decision));
  exception when others then
    get stacked diagnostics v_etat = returned_sqlstate, v_detail = pg_exception_detail;
    -- Interblocage, annulation, délai dépassé, verrou indisponible : rendus tels quels (l'appelant recommence) ; jamais avalés.
    if v_etat in ('40001', '40P01', '57014', '55P03', '25P02') then raise; end if;
    -- Une autre facture de ce fournisseur porte déjà ce numéro (index uniques de 004) : un refus NOMMÉ, jamais l'erreur brute.
    if v_etat = '23505' then
      return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'doublon_meme_numero');
    end if;
    -- L'agence a disparu entre la vérification et l'écriture (clé étrangère) : le même refus nommé.
    if v_etat = '23503' then
      return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'agence_introuvable');
    end if;
    if v_etat = 'P0001' and coalesce(v_detail, '') ~ '^[a-z_]{1,60}$' then
      return jsonb_build_object('comptee', false, 'deja', false, 'raison', case v_detail when 'agence_obligatoire' then 'agence_a_choisir' else v_detail end);
    end if;
    raise;
  end;
  return jsonb_build_object('comptee', true, 'deja', false, 'raison', null, 'decision_id', v_decision);
end $$;
drop function if exists public.facture_main_faire_compter(uuid);
drop function if exists public.facture_meme_a_trancher(uuid);
do $$
declare f text;
begin
  foreach f in array array['factures_saisir_main(uuid, numeric, date, uuid, numeric)', 'factures_refuser_meme(uuid, uuid)', 'factures_compter(uuid, uuid, text, uuid)'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
