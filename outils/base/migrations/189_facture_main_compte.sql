-- 189 : LA FACTURE SAISIE À LA MAIN SANS PDF COMPTE TOUT DE SUITE DANS SON CHANTIER, JAMAIS DEUX FOIS (spec facture-sans-pdf, brief A3, LOT 1 ; décisions 27, 31, 33 et 34).
-- PAS ENCORE INSTALLÉE. NE PAS INSTALLER AVANT LA FUSION DU LOT 2 (le « Oui » sur une saisie qui compte) : entre les deux, une saisie qui compte ne peut recevoir que « Non »
-- (le « Oui » reste refusé, « saisie_decidee »), donc compter deux fois. Installation SEULE, par son fichier : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après.
-- MODIFIE DES DONNÉES EXISTANTES : NON. Aucune table, aucune colonne, aucune vue ; aucune ligne lue en écriture à l'installation. Le code marche sans elle.
--
-- Ce que fait ce fichier :
--   1. facture_meme_a_trancher(facture) : la facture est-elle l'un des DEUX côtés d'un couple « C'est la même facture ? » sans réponse (v_factures_meme_possible, 121) ?
--   2. facture_main_faire_compter(facture) : fait compter une saisie « à réclamer », par LA MÊME mise à jour de la vue `factures` que factures_compter (déclencheur de 074 : agence,
--      chantier revérifié, décision, lignes) et la même ligne au journal, origine « saisie_main ». « Compter » reste le statut interne `acceptee`, défini à un seul endroit. Il n'y a aucun
--      contrôle à recalculer : il n'y a pas de PDF (décision 31). Rend null (elle compte) ou la raison : pas_allume, meme_facture_a_trancher, agence_a_choisir.
--   3. factures_saisir_main reçoit p_chantier_id et p_etablissement_id (facultatifs, en dernier). Une seule fonction de ce nom à la fin : l'ancienne signature est retirée d'abord
--      (deux versions avec des valeurs par défaut rendraient les appels ambigus). Les appels à 3 et à 5 arguments, en position ou nommés, marchent comme avant.
--      Tous les refus passent AVANT la première écriture. Agence vide : l'agence active unique du fournisseur. L'agence et le chantier restent sur la fiche même si la saisie ne compte pas.
--      Réponse sans PDF : { ok, facture_id, avertissements, compte, raison, meme_possible } ; avec PDF (p_facture_id) : comme avant, mot pour mot.
--   4. factures_compter (145) : une branche de plus, bornée par « 189 : début / fin de la branche » : refus `meme_facture_a_trancher`. Le reste est recopié mot pour mot.
--   5. factures_refuser_meme (121) : après le « Non », la saisie qui attendait compte dans la même transaction. Branche bornée, le reste mot pour mot. Réponse : { ok, compte, raison }.
-- La règle (décision 31), en une phrase : tant qu'une personne n'a pas répondu à « C'est la même facture ? », une seule des deux factures peut être « engagée ».
--
-- Refus nouveaux (P0001, code dans « detail ») : montant_ht_obligatoire, chantier_introuvable, chantier_termine, chantier_suspendu, chantier_archive, agence_introuvable, agence_inactive,
-- agence_autre_fournisseur, chantier_ou_agence_avec_pdf. Un refus du déclencheur pendant le comptage annule toute la saisie, avec son code.
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 074, 121, 128, 145 et 175 (garde ci-dessous). Dans un espace dont l'interrupteur (145) est éteint, une saisie reste « à traiter » et la réponse le dit.
--   (2) APRÈS UN REJEU DE 007, 121, 128, 145 OU 175 : REJOUER 189. 121 seule remettrait l'ancienne signature À CÔTÉ de la neuve ; 145 seule retirerait le verrou ; 007 redonne des droits aux robots.
--   (3) Retour arrière : scripts/189-revenir.sql (avant 121-revenir.sql ou 145-revenir.sql). Une saisie qui compte le reste.
-- Rejouable. Absent chez les clients de la plateforme (pas de base de données). Prouvée par le test 189_facture_main_compte.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_factures_meme_possible') is null or to_regclass('public.v_factures_a_reclamer') is null or to_regprocedure('public.factures_refuser_meme(uuid, uuid)') is null then
    raise exception '189 demande la migration 121 (facture à la main) : installer 121 d''abord';
  end if;
  if to_regprocedure('public.factures_confirmer_meme(uuid, uuid)') is null then
    raise exception '189 demande la migration 128 (« Oui, c''est la même facture ») : installer 128 d''abord';
  end if;
  if to_regprocedure('public.factures_compter(uuid, uuid, text, uuid)') is null or to_regprocedure('public.sans_validation_actif()') is null then
    raise exception '189 demande la migration 145 (compter sans valider) : installer 145 d''abord';
  end if;
  if to_regprocedure('public.poser_agence_facture(uuid, uuid, uuid, text, uuid)') is null then
    raise exception '189 demande la migration 175 (agence enregistrée tout de suite) : installer 175 d''abord';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le verrou : une question « C'est la même facture ? » sans réponse, des deux côtés
-- Sortie rapide : aucune saisie à réclamer dans l'espace, donc aucun couple (la vue des couples n'est pas calculée).
create or replace function public.facture_meme_a_trancher(p_facture_id uuid) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select case when not exists (select 1 from public.v_factures_a_reclamer r where r.a_reclamer) then false
              else exists (select 1 from public.v_factures_meme_possible p where p.manuelle_id = p_facture_id or p.autre_id = p_facture_id) end
$$;
comment on function public.facture_meme_a_trancher(uuid) is 'Vrai si cette facture est l''un des deux côtés d''un couple « C''est la même facture ? » sans réponse : elle ne peut pas commencer à compter (189).';

-- ------------------------------------------------------------------ 2. Faire compter une saisie sans PDF (droits de l'appelant ; rôle porte seulement)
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
comment on function public.facture_main_faire_compter(uuid) is 'Fait compter une facture saisie à la main sans PDF (aucun contrôle à recalculer), par la même mise à jour que factures_compter. Rend null si elle compte, sinon la raison. Une personne seulement.';

-- ------------------------------------------------------------------ 3. La saisie (corps de 121, trois branches bornées ; une seule fonction de ce nom à la fin)
drop function if exists public.factures_saisir_main(uuid, numeric, date, uuid, numeric);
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

-- ------------------------------------------------------------------ 4. factures_compter (corps de 145, une branche bornée)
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

-- ------------------------------------------------------------------ 5. « Non, ce sont deux factures » (corps de 121, une branche bornée)
create or replace function public.factures_refuser_meme(p_manuelle_id uuid, p_autre_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.utilisateur_courant();
  v_raison text; v_detail text;   -- 189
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
  -- 189 : début de la branche
  -- La saisie qui attendait cette réponse compte maintenant, si plus rien ne la retient. Un refus de la base (chantier terminé, agence désactivée depuis…) n'annule JAMAIS le « Non » :
  -- la réponse le nomme, et la saisie reste « à traiter ».
  begin
    v_raison := public.facture_main_faire_compter(p_manuelle_id);
  exception
    when unique_violation then v_raison := 'doublon_meme_numero';
    when raise_exception then
      get stacked diagnostics v_detail = pg_exception_detail;
      if coalesce(v_detail, '') !~ '^[a-z_]{1,60}$' then raise; end if;
      v_raison := v_detail;
  end;
  return jsonb_build_object('ok', true, 'compte', v_raison is null, 'raison', v_raison);
  -- 189 : fin de la branche
end $$;

-- ------------------------------------------------------------------ 6. Les droits (007 redonne tout à chaque rejeu : ces « revoke » le reprennent à CHAQUE passage)
do $$
declare f text;
begin
  foreach f in array array['facture_meme_a_trancher(uuid)', 'facture_main_faire_compter(uuid)', 'factures_saisir_main(uuid, numeric, date, uuid, numeric, uuid, uuid)',
                           'factures_refuser_meme(uuid, uuid)', 'factures_compter(uuid, uuid, text, uuid)'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
