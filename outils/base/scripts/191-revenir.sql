-- 191 : RETOUR ARRIÈRE (pas une migration ; joué par le test 191). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec une sauvegarde avant. Rejouable.
-- Remet MOT POUR MOT les corps de 189 (facture_meme_a_trancher, facture_main_faire_compter, factures_saisir_main, factures_compter), de 128 (factures_confirmer_meme) et de 113
-- (annuler_rejet_facture), puis retire les fonctions neuves et le droit de lecture de 191. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : un PDF rattaché, ses lignes et ses liens restent.
-- ATTENTION : 189 SEULE laisse le « Oui » refusé sur une saisie qui compte : jouer ensuite 189-revenir.sql, ou remettre 191. Un PDF rattaché à une saisie qui compte et pas encore lu ne le
-- sera plus. À jouer AVANT 189-revenir.sql, 145-revenir.sql, 140-revenir.sql, 128-revenir.sql, 121-revenir.sql ou 113-revenir.sql. Pour tout remettre : migrations/191_facture_main_oui_comptee.sql.
-- 194 (« Joindre le PDF ») s'appuie sur les fonctions et le droit de lecture de 191 : si une de ses branches est en place, jouer D'ABORD scripts/194-revenir.sql ; arrêt avant toute écriture.
select exists (select 1 from pg_proc where oid in (to_regprocedure('public.factures_scans_cadenas()'), to_regprocedure('public.scan_du_oui_a_lire(uuid)'), to_regprocedure('public.saisie_main_poser_lignes(uuid, jsonb, text)'))
                 and position('194 : début' in prosrc) > 0) as stop194 \gset
\if :stop194
  \echo ARRÊT : la migration 194 est installée : joue d abord scripts/194-revenir.sql. Rien n est fait.
  select 1/0;
\endif
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
create or replace function public.facture_meme_a_trancher(p_facture_id uuid) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select case when not exists (select 1 from public.v_factures_a_reclamer r where r.a_reclamer) then false
              else exists (select 1 from public.v_factures_meme_possible p where p.manuelle_id = p_facture_id or p.autre_id = p_facture_id) end
$$;

create or replace function public.facture_main_faire_compter(p_facture_id uuid) returns text
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_agence uuid; v_statut public.statut_facture; v_n integer; v_decision uuid;
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Une facture se saisit à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_qui is null or not public.est_personne_valide(v_qui) then
    raise exception 'Ce geste demande une personne connue de cet espace' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  select i.etablissement_id into v_agence from public.factures_identite i where i.id = p_facture_id for update;
  if not found or not public.facture_est_a_reclamer(p_facture_id) then
    raise exception 'Cette facture n''est pas une saisie sans PDF' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  v_statut := public.statut_de_facture(p_facture_id);
  if v_statut = 'acceptee' then return null; end if;   -- elle compte déjà
  if v_statut <> 'a_valider' then return 'facture_rejetee'; end if;
  if not public.sans_validation_actif() then return 'pas_allume'; end if;
  if public.facture_meme_a_trancher(p_facture_id) then return 'meme_facture_a_trancher'; end if;
  if v_agence is null then return 'agence_a_choisir'; end if;
  -- LA MÊME mise à jour que factures_compter (145) : le déclencheur de 074 vérifie l'agence et le chantier de la fiche, écrit la décision et rattache les lignes.
  update public.factures set
    statut = 'acceptee', motif_refus = null, decide_par = v_qui, decide_par_id = public.personne_id(v_qui),
    etablissement_id = v_agence,
    acceptee_malgre_alerte = false, alertes_a_la_decision = null, motif_acceptation = null
  where id = p_facture_id and statut = 'a_valider';
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    raise exception 'Comptage impossible' using errcode = 'P0001', detail = 'comptage_impossible';
  end if;
  select d.id into v_decision from public.factures_decisions d
   where d.facture_id = p_facture_id and d.decision = 'accepter' order by d.rang desc limit 1;
  perform public.journaliser_modification('factures', p_facture_id, 'modification', v_qui, public.personne_id(v_qui), null,
    jsonb_build_object('quoi', 'comptage', 'origine', 'saisie_main', 'decision_id', v_decision));
  return null;
end $$;

create or replace function public.factures_saisir_main(p_fournisseur_id uuid, p_montant_ttc numeric, p_date_facture date,
                                                       p_facture_id uuid default null, p_montant_ht numeric default null,
                                                       p_chantier_id uuid default null, p_etablissement_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_nom text; v_siren text; v_id uuid; v_i public.factures_identite%rowtype;
  v_av text[] := array[]::text[];
  v_ids uuid[];
  -- 189
  v_ch_statut public.statut_chantier; v_ch_archive boolean;
  v_ag_id uuid; v_ag_four uuid; v_ag_actif boolean; v_ag_fusion uuid; v_agences uuid[];
  v_raison text; v_meme uuid[];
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

  -- 189 : début de la branche (contrôles : rien n'est encore écrit)
  if p_facture_id is not null and (p_chantier_id is not null or p_etablissement_id is not null) then
    raise exception 'Le chantier et l''agence ne se donnent qu''à une saisie sans PDF' using errcode = 'P0001', detail = 'chantier_ou_agence_avec_pdf';
  end if;
  if p_chantier_id is not null then
    if p_montant_ht is null then
      raise exception 'Avec un chantier, le montant hors taxes est obligatoire' using errcode = 'P0001', detail = 'montant_ht_obligatoire';
    end if;
    -- Les mêmes vérifications et les mêmes codes que relier_facture_chantier (005).
    select c.statut, c.archive into v_ch_statut, v_ch_archive from public.chantiers c where c.id = p_chantier_id for share;
    if not found then
      raise exception 'Saisie refusée : ce chantier n''existe pas' using errcode = 'P0001', detail = 'chantier_introuvable';
    end if;
    if v_ch_statut = 'termine' then
      raise exception 'Saisie refusée : le chantier est terminé' using errcode = 'P0001', detail = 'chantier_termine';
    elsif v_ch_statut = 'suspendu' then
      raise exception 'Saisie refusée : le chantier est suspendu' using errcode = 'P0001', detail = 'chantier_suspendu';
    end if;
    if v_ch_archive then
      raise exception 'Saisie refusée : le chantier est archivé' using errcode = 'P0001', detail = 'chantier_archive';
    end if;
  end if;
  if p_etablissement_id is not null then
    -- L'agence donnée : fusionnée, sa cible (règle de 074) ; de CE fournisseur ; active.
    select e.id, e.fournisseur_id, e.actif, e.fusionne_dans into v_ag_id, v_ag_four, v_ag_actif, v_ag_fusion
      from public.etablissements_fournisseur e where e.id = p_etablissement_id for share;
    if found and v_ag_fusion is not null then
      select e.id, e.fournisseur_id, e.actif into v_ag_id, v_ag_four, v_ag_actif from public.etablissements_fournisseur e where e.id = v_ag_fusion for share;
    end if;
    if not found then
      raise exception 'Saisie refusée : cette agence n''existe pas' using errcode = 'P0001', detail = 'agence_introuvable';
    end if;
    if v_ag_four is distinct from p_fournisseur_id then
      raise exception 'Saisie refusée : cette agence est celle d''un autre fournisseur' using errcode = 'P0001', detail = 'agence_autre_fournisseur';
    end if;
    if v_ag_actif is not true then
      raise exception 'Saisie refusée : cette agence est désactivée' using errcode = 'P0001', detail = 'agence_inactive';
    end if;
  elsif p_facture_id is null then
    -- Pas d'agence donnée : l'agence active UNIQUE du fournisseur ; aucune ou plusieurs : à choisir.
    v_agences := array(select e.id from public.etablissements_fournisseur e
                        where e.fournisseur_id = p_fournisseur_id and e.actif and e.fusionne_dans is null order by e.id limit 2);
    if cardinality(v_agences) = 1 then v_ag_id := v_agences[1]; end if;
  end if;
  -- 189 : fin de la branche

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
  -- 189 : début de la branche (une saisie SANS PDF : l'agence, le chantier, puis le comptage ; avec PDF : rien ne change)
  if p_facture_id is null then
    if v_ag_id is not null then
      perform public.poser_agence_facture(v_id, null, v_ag_id, v_qui);   -- gardée même si la saisie ne compte pas encore
    end if;
    if p_chantier_id is not null then
      update public.factures set chantier_id = p_chantier_id where id = v_id;   -- la fiche « à traiter » porte son chantier ; le comptage le revérifie et n'y touche pas
    end if;
    v_meme := array(select p.autre_id from public.v_factures_meme_possible p where p.manuelle_id = v_id order by p.autre_id);
    v_raison := public.facture_main_faire_compter(v_id);
    return jsonb_build_object('ok', true, 'facture_id', v_id, 'avertissements', to_jsonb(v_av),
                              'compte', v_raison is null, 'raison', v_raison, 'meme_possible', to_jsonb(v_meme));
  end if;
  -- 189 : fin de la branche
  return jsonb_build_object('ok', true, 'facture_id', v_id, 'avertissements', to_jsonb(v_av));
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
  -- 189 : début de la branche
  -- Tant qu'une personne n'a pas répondu à « C'est la même facture ? », une seule des deux factures peut compter : cette fonction refuse les DEUX côtés du couple.
  if public.facture_meme_a_trancher(p_facture_id) then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'meme_facture_a_trancher');
  end if;
  -- 189 : fin de la branche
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

create or replace function public.factures_confirmer_meme(p_manuelle_id uuid, p_autre_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_n integer; v_statut_a public.statut_facture; v_type text; v_scan public.factures_scans%rowtype; v_nouveau uuid; v_rejet jsonb;
begin
  -- 1. La voie (liste positive : écran, assistant ; jamais n8n, la routine, un robot) et une personne connue.
  if not public.facture_main_voie_permise() then
    raise exception 'Ce choix se fait à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_qui is null or not public.est_personne_valide(v_qui) then
    raise exception 'Ce choix demande une personne connue de cet espace' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  -- 1 bis. La maison lit ses factures elle-même : sinon le PDF joint à la saisie ne serait jamais lu (avant toute écriture).
  if public.moteur_lecture_factures() is distinct from 'notre_code' then
    raise exception 'Cette maison ne lit pas encore ses factures elle-même' using errcode = 'P0001', detail = 'lecture_n8n';
  end if;
  -- 2. Les verrous des deux identités, DANS L'ORDRE de leur identifiant (jamais deux appels croisés qui s'attendent). Une identité absente ou d'un autre espace (sécurité par ligne) : couple_inconnu.
  if p_manuelle_id is null or p_autre_id is null or p_manuelle_id = p_autre_id then
    raise exception 'Ces deux factures ne vont pas ensemble' using errcode = 'P0001', detail = 'couple_inconnu';
  end if;
  perform 1 from public.factures_identite i where i.id in (p_manuelle_id, p_autre_id) order by i.id for update;
  get diagnostics v_n = row_count;
  if v_n <> 2 then
    raise exception 'Ces deux factures ne vont pas ensemble' using errcode = 'P0001', detail = 'couple_inconnu';
  end if;
  -- 3. Déjà fait : M est une saisie à la main qui a déjà son fichier. (Une facture qui n'est pas une saisie à la main : couple inconnu.)
  if not exists (select 1 from public.factures_a_la_main h where h.facture_id = p_manuelle_id) then
    raise exception 'Ces deux factures ne vont pas ensemble' using errcode = 'P0001', detail = 'couple_inconnu';
  end if;
  if exists (select 1 from public.factures_meme_confirmes c where c.manuelle_id = p_manuelle_id) or not public.facture_est_a_reclamer(p_manuelle_id) then
    raise exception 'Cette facture a déjà son PDF' using errcode = 'P0001', detail = 'deja_rattachee';
  end if;
  -- 4 (statut de M). Une saisie déjà traitée (agence choisie, rejetée) : la routine ne lirait plus rien ; rouvrir d'abord.
  if public.statut_de_facture(p_manuelle_id) <> 'a_valider' then
    raise exception 'Cette facture a déjà été traitée' using errcode = 'P0001', detail = 'saisie_decidee';
  end if;
  -- 4. Le couple est toujours valable : la vue des couples garantit même fournisseur, même TTC au centime, M à réclamer, A avec fichier, non rejetée, pas d'essai, aucun refus mémorisé.
  if not exists (select 1 from public.v_factures_meme_possible p where p.manuelle_id = p_manuelle_id and p.autre_id = p_autre_id) then
    raise exception 'Ces deux factures ne vont pas ensemble' using errcode = 'P0001', detail = 'couple_inconnu';
  end if;
  -- 5 (statut et type de A), relus ICI sous les verrous.
  v_statut_a := public.statut_de_facture(p_autre_id);
  if v_statut_a not in ('a_valider', 'acceptee') then
    raise exception 'Cette facture vient d''être modifiée' using errcode = 'P0001', detail = 'a_change';
  end if;
  select f.type_document into v_type from public.factures f where f.id = p_autre_id;
  if coalesce(v_type, 'facture') <> 'facture' then
    raise exception 'Le document reçu n''est pas une facture' using errcode = 'P0001', detail = 'autre_pas_facture';
  end if;
  -- 6. Le scan à reprendre : le scan « courriel:courrier » de A qui a un fichier, le plus ancien. Un autre chemin (ancienne lecture par n8n) : le PDF ne peut pas être relu ici.
  select s.* into v_scan from public.factures_scans s
   where s.facture_id = p_autre_id and s.source_nom = 'courriel:courrier' and nullif(btrim(coalesce(s.fichier_path, '')), '') is not null
   order by s.rang limit 1;
  if not found then
    raise exception 'Le PDF de la facture reçue ne peut pas être relu ici' using errcode = 'P0001', detail = 'pdf_introuvable';
  end if;
  -- 5 (type de M). Le type de la saisie est verrouillé « facture » : une relecture qui dirait « avoir » ne change ni son type ni le signe de sa ligne de Trésorerie.
  perform public.corriger_champ(p_manuelle_id, 'type_document', 'facture', 'information_du_fournisseur');
  -- 7. Le scan neuf de M : le même fichier que celui de A (aucune copie), rattaché à M. La marque dit au cadenas « c'est la fonction du Oui, pour CETTE facture » (jamais posable utilement par un robot :
  --    le cadenas exige aussi la voie d'une personne). Une violation d'unicité (même couple en même temps) : « déjà rattachée », jamais une erreur brute.
  begin
    perform set_config('app.meme_facture_porte', p_manuelle_id::text, true);
    insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, extraction_erreur)
    values ('courriel:courrier', p_manuelle_id::text || '/' || v_scan.id::text, p_manuelle_id, v_scan.fichier_path, v_scan.piece_jointe, 'lecture non branchée')
    returning id into v_nouveau;
    perform set_config('app.meme_facture_porte', '', true);
    -- 8. La trace.
    perform set_config('app.facture_main_porte', '1', true);
    insert into public.factures_meme_confirmes (manuelle_id, autre_id, scan_id) values (p_manuelle_id, p_autre_id, v_nouveau);
    perform set_config('app.facture_main_porte', '', true);
  exception when unique_violation then
    raise exception 'Cette facture a déjà son PDF' using errcode = 'P0001', detail = 'deja_rattachee';
  end;
  -- 9. Le rejet de A : « Doublon », original = M. Aucune phrase de nom ni de montant (dépôt public).
  v_rejet := public.rejeter_facture(p_autre_id, 'doublon', 'Même facture que la saisie à la main, confirmé par une personne.', p_manuelle_id, v_statut_a::text, v_qui, null);
  -- 10. Retour (le serveur le filtre en liste blanche).
  return jsonb_build_object('ok', true, 'facture_id', p_manuelle_id, 'rejetee_id', p_autre_id, 'lecture', 'en_attente',
                            'autre_ancien_statut', v_rejet ->> 'ancien_statut',
                            'autre_suivis_en_cours', coalesce((v_rejet ->> 'suivis_en_cours')::integer, 0));
end $$;

create or replace function public.annuler_rejet_facture(p_facture_id uuid, p_phrase text, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := btrim(coalesce(p_qui, ''));
  v_qui_id uuid;
  v_phrase text := btrim(coalesce(p_phrase, ''));
  v_statut public.statut_facture;
  v_rejet public.factures_decisions%rowtype;
  v_acc public.factures_decisions%rowtype;
  v_iban text; v_siren text; v_ch uuid; v_ag uuid;
  v_n integer;
  v_etat text; v_detail text;
begin
  if char_length(v_qui) = 0 then
    raise exception 'Annulation : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  -- La ligne « accepter » remise exige le décideur (cadenas de 004) : jamais nul.
  v_qui_id := coalesce(p_qui_id, public.personne_id(v_qui));
  if v_qui_id is null then
    raise exception 'Annulation refusée : identifiant de la personne manquant' using errcode = 'P0001', detail = 'decideur_manquant';
  end if;
  if char_length(v_phrase) < 3 or char_length(v_phrase) > 500 then
    raise exception 'Annulation : dis pourquoi (3 à 500 caractères)' using errcode = 'P0001', detail = 'motif_obligatoire';
  end if;

  perform 1 from public.factures_identite where id = p_facture_id for update;
  if not found then
    raise exception 'Facture introuvable : %', p_facture_id using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  v_statut := public.statut_de_facture(p_facture_id);
  if v_statut <> 'refusee' then
    raise exception 'Cette facture n''est pas rejetée' using errcode = 'P0001', detail = 'facture_non_rejetee';
  end if;
  select d.* into v_rejet from public.factures_decisions d where d.facture_id = p_facture_id order by d.rang desc limit 1;

  insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif, ancien_statut)
  values (p_facture_id, 'rejet_annule', v_qui, v_qui_id, v_phrase, 'refusee');

  if v_rejet.ancien_statut is distinct from 'acceptee' then
    return jsonb_build_object('retour', 'a_traiter', 'raison', null);
  end if;

  -- La facture avait son agence choisie : remise « agence choisie » par la règle de l'acceptation (déclencheur de la vue factures), avec ce que la dernière
  -- acceptation portait. TOUT refus (point de reprise) : elle reste « à traiter ».
  select d.* into v_acc from public.factures_decisions d where d.facture_id = p_facture_id and d.decision = 'accepter' and d.rang < v_rejet.rang
   order by d.rang desc limit 1;
  begin
    -- Même règle que decider_facture (041), RECOPIÉE : un IBAN déclaré faux pour un autre fournisseur demande l'avertissement « iban-partage » rouge déjà accepté.
    -- La PR D (115) devra corriger aussi cet exemplaire (voir l'en-tête).
    select f.iban_normalise, f.fournisseur_siren into v_iban, v_siren from public.factures f where f.id = p_facture_id;
    if v_iban is not null and public.iban_faux_ailleurs(v_iban, v_siren)
       and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(v_acc.alertes_a_la_decision) = 'array' then v_acc.alertes_a_la_decision else '[]'::jsonb end) x
                        where x ->> 'code' = 'iban-partage' and x ->> 'niveau' = 'rouge') then
      raise exception 'Cet IBAN a été déclaré faux pour un autre fournisseur' using errcode = 'P0001', detail = 'iban_faux_ailleurs_non_confirme';
    end if;
    select i.chantier_id, i.etablissement_id into v_ch, v_ag from public.factures_identite i where i.id = p_facture_id;
    update public.factures set
      statut = 'acceptee', motif_refus = null, decide_par = v_qui, decide_par_id = v_qui_id,
      chantier_id = v_ch, etablissement_id = v_ag,
      acceptee_malgre_alerte = coalesce(v_acc.acceptee_malgre_alerte, false),
      alertes_a_la_decision = case when coalesce(v_acc.acceptee_malgre_alerte, false) then v_acc.alertes_a_la_decision end,
      motif_acceptation = case when coalesce(v_acc.acceptee_malgre_alerte, false) then v_acc.motif_acceptation end
     where id = p_facture_id and statut = 'a_valider';
    get diagnostics v_n = row_count;
    if v_n <> 1 then
      raise exception 'Remise impossible' using errcode = 'P0001', detail = 'remise_impossible';
    end if;
  exception when others then
    get stacked diagnostics v_etat = returned_sqlstate, v_detail = pg_exception_detail;
    -- Interblocage, annulation, délai dépassé, verrou indisponible : rendus tels quels (l'appelant recommence) ; jamais avalés.
    if v_etat in ('40001', '40P01', '57014', '55P03', '25P02') then raise; end if;
    return jsonb_build_object('retour', 'a_traiter',
      'raison', case when v_etat = '23505' then 'doublon_deja_acceptee'
                     when v_etat = 'P0001' and coalesce(v_detail, '') ~ '^[a-z_]{1,60}$' then v_detail
                     else 'refus_base' end);
  end;
  return jsonb_build_object('retour', 'acceptee', 'raison', null);
end $$;

drop function if exists public.relier_lignes_saisies_main(integer);
drop function if exists public.saisie_main_poser_lignes(uuid, jsonb, text);
drop function if exists public.scan_du_oui_a_lire(uuid);
drop function if exists public.agence_du_fournisseur_saisi(uuid, uuid);
drop function if exists public.facture_meme_confirmee(uuid);
drop function if exists public.facture_saisie_en_double(uuid);
drop function if exists public.facture_meme_verrou(uuid[]);
revoke select (espace_id, manuelle_id, scan_id) on public.factures_meme_confirmes from robot_lecture;
do $$
declare f text;
begin
  foreach f in array array['facture_meme_a_trancher(uuid)', 'facture_main_faire_compter(uuid)', 'factures_saisir_main(uuid, numeric, date, uuid, numeric, uuid, uuid)',
                           'factures_compter(uuid, uuid, text, uuid)', 'factures_confirmer_meme(uuid, uuid)', 'annuler_rejet_facture(uuid, text, text, uuid)'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
