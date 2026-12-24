-- 191 : « OUI, C'EST LA MÊME FACTURE » SUR UNE SAISIE QUI COMPTE DÉJÀ, ET LA LECTURE DE SON PDF (spec facture-sans-pdf, brief A3, LOT 2, § 3.7 ; décisions 20, 21 et 31).
-- PAS ENCORE INSTALLÉE. S'installe ENSEMBLE avec 189 : 189 puis 191, dans la même opération (sauvegarde avant, répétition à blanc, une transaction par fichier, comptages avant / après).
-- MODIFIE DES DONNÉES EXISTANTES : NON. Aucune table, aucune colonne, aucune vue ; aucune ligne écrite à l'installation. Le code du serveur marche sans elle.
--
-- Ce que fait ce fichier (chaque corps repris est recopié MOT POUR MOT, les ajouts bornés par « 191 : début / fin de la branche ») :
--   1. facture_meme_a_trancher (189) répond pour UNE facture : même fournisseur et même TTC d'abord ; la vue de tous les couples (121, seule définition) n'est lue que si un couple est possible.
--   2. Un verrou par fournisseur (facture_meme_verrou) : une saisie et un comptage faits au même instant passent l'un après l'autre.
--   3. facture_main_faire_compter : la question ne retient plus la saisie pendant son propre « Oui » ; deux raisons neuves : saisie_en_double (une autre saisie à la main du même
--      fournisseur, du même TTC et de la même date compte déjà) et agence_autre_fournisseur (l'agence de la fiche est celle d'un autre fournisseur que celui saisi).
--   4. factures_saisir_main et factures_compter : le verrou ; pour factures_compter, le refus agence_autre_fournisseur sur une saisie sans PDF, et la question relue après la mise à jour
--      (l'agence peut dire le fournisseur d'une facture arrivée sans SIREN) : le comptage est annulé, l'agence choisie reste sur la fiche pour que la question se voie.
--   5. factures_confirmer_meme (128) : une saisie qui compte n'est plus refusée (saisie_decidee : seulement une saisie REJETÉE) ; une saisie qui attendait la réponse compte dans la même
--      transaction, AVANT de recevoir son scan. Un comptage impossible n'annule jamais le « Oui ». Réponse : deux clés de plus, compte et raison.
--   6. annuler_rejet_facture (113) : la facture ne revient pas compter à côté d'une autre (question ouverte, ou saisie refaite) : elle reste « à traiter », la raison est dite.
--      facture_meme_confirmee (neuve) : après un « Oui », une seule des deux compte. annuler_rejet_facture et factures_compter refusent la facture reçue tant que la saisie n'est pas rejetée, et
--      la saisie si la facture reçue compte de nouveau : raison neuve meme_facture_confirmee.
--   7. scan_du_oui_a_lire(scan) : LA phrase « saisie à la main, qui compte, scan du Oui, pas encore lu », seule exception au « on ne lit pas une facture décidée » ; lue par la routine.
--   8. saisie_main_poser_lignes (rôle de lecture) : les lignes de ce PDF, une seule fois, jamais un effacement ; relier_lignes_saisies_main (routine) : leurs liens d'articles, repris au
--      plus une fois par jour s'ils échouent.
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 113, 114, 121, 128, 140, 145, 175 et 189 (garde ci-dessous).
--   (2) APRÈS UN REJEU DE 007, 113, 121, 128, 140, 145 OU 189 : REJOUER 191 (elles remettent les anciens corps ou les anciens droits ; 121, 128, 145 et 175 demandent 189 d'abord).
--   (3) Retour arrière : scripts/191-revenir.sql, à jouer AVANT 189-revenir.sql.
-- Rejouable. Absent chez les clients de la plateforme (pas de base de données). Prouvée par le test 191_facture_main_oui_comptee.sql et par tester-lecture.mjs (la vraie routine).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.facture_main_faire_compter(uuid)') is null or to_regprocedure('public.facture_meme_a_trancher(uuid)') is null then
    raise exception '191 demande la migration 189 (saisie sans PDF qui compte) : installer 189 d''abord';
  end if;
  if to_regprocedure('public.annuler_rejet_facture(uuid, text, text, uuid)') is null then
    raise exception '191 demande la migration 113 (rejet d''une facture) : installer 113 d''abord';
  end if;
  if to_regprocedure('public.relier_lignes_relues(uuid)') is null or to_regprocedure('public.liens_arrivee_dernier(uuid)') is null then
    raise exception '191 demande les migrations 114 et 140 (liens d''articles) : installer 114 et 140 d''abord';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Une question « C'est la même facture ? » sans réponse, pour UNE facture
-- Le tri d'avant est PLUS LARGE que la vue (tout TTC lu ou corrigé un jour, égal à celui de cette facture) : il ne fait que dire « aucun couple possible ». Le oui vient toujours de la vue.
create or replace function public.facture_meme_a_trancher(p_facture_id uuid) returns boolean
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_four uuid; v_siren text; v_ttc numeric; v_main boolean; v_possible boolean;
begin
  v_four := public.fournisseur_facture_ia(p_facture_id);
  if v_four is null then return false; end if;
  v_main := exists (select 1 from public.factures_a_la_main h where h.facture_id = p_facture_id);
  if v_main and not public.facture_est_a_reclamer(p_facture_id) then return false; end if;
  if not v_main and not exists (select 1 from public.factures_a_la_main) then return false; end if;
  select f.montant_ttc into v_ttc from public.factures f where f.id = p_facture_id;
  if v_ttc is null then return false; end if;
  select f.siren into v_siren from public.fournisseurs f where f.id = v_four;
  select exists (
    select 1
      from (select i.id from public.factures_identite i where i.fournisseur_id = v_four
            union
            select i.id from public.etablissements_fournisseur e join public.factures_identite i on i.etablissement_id = e.id where e.fournisseur_id = v_four
            union
            select i.id from public.factures_identite i where v_siren is not null and i.fournisseur_siren = v_siren) c
     where c.id <> p_facture_id
       and exists (select 1 from public.factures_a_la_main h where h.facture_id = c.id) <> v_main   -- l'autre côté du couple
       and (exists (select 1 from public.factures_scans s where s.facture_id = c.id and s.montant_ttc = v_ttc)
            or exists (select 1 from public.factures_corrections k
                        where k.facture_id = c.id and k.champ = 'montant_ttc' and k.valeur is not null
                          and case when k.valeur ~ '^[0-9]{1,15}([.][0-9]{1,6})?$' then round(k.valeur::numeric, 2) = v_ttc else true end)))
    into v_possible;
  if not v_possible then return false; end if;
  return exists (select 1 from public.v_factures_meme_possible p where p.manuelle_id = p_facture_id or p.autre_id = p_facture_id);
end $$;
comment on function public.facture_meme_a_trancher(uuid) is 'Vrai si cette facture est l''un des deux côtés d''un couple « C''est la même facture ? » sans réponse : elle ne peut pas commencer à compter (189 ; 191 : cherché pour cette facture seulement).';

-- ------------------------------------------------------------------ 2. Les trois aides : le verrou, la saisie faite deux fois, l'agence du fournisseur saisi
-- Le verrou de transaction, un par fournisseur, toujours dans le même ordre. Pris APRÈS le verrou de la fiche, jamais avant (sauf pour une saisie, dont la fiche n'existe pas encore).
create or replace function public.facture_meme_verrou(p_fournisseurs uuid[]) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v uuid;
begin
  for v in select distinct x from unnest(p_fournisseurs) x where x is not null order by x loop
    perform pg_advisory_xact_lock(hashtextextended('meme_facture:' || v::text, 0));
  end loop;
end $$;
comment on function public.facture_meme_verrou(uuid[]) is 'Le verrou « une facture de ce fournisseur commence à compter » : une saisie à la main et un comptage au même instant passent l''un après l''autre (191).';

create or replace function public.facture_saisie_en_double(p_facture_id uuid) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select exists (
    select 1
      from public.factures_a_la_main m
      join public.factures_identite i on i.id = m.facture_id
      join public.factures f on f.id = m.facture_id
      join public.factures_identite i2 on i2.fournisseur_id = i.fournisseur_id and i2.id <> i.id
      join public.factures_a_la_main m2 on m2.facture_id = i2.id
      join public.factures f2 on f2.id = i2.id
     where m.facture_id = p_facture_id
       and f2.statut = 'acceptee' and f2.montant_ttc = f.montant_ttc and f2.date_facture = f.date_facture
       and not exists (select 1 from public.v_factures_test t where t.facture_id = i2.id))
$$;
comment on function public.facture_saisie_en_double(uuid) is 'Vrai si une AUTRE facture saisie à la main, du même fournisseur, du même TTC et de la même date, compte déjà (191).';

create or replace function public.agence_du_fournisseur_saisi(p_facture_id uuid, p_etablissement_id uuid) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select coalesce((select coalesce(c.fournisseur_id, e.fournisseur_id) = i.fournisseur_id
                     from public.factures_identite i, public.etablissements_fournisseur e
                     left join public.etablissements_fournisseur c on c.id = e.fusionne_dans
                    where i.id = p_facture_id and e.id = p_etablissement_id), true)
$$;
comment on function public.agence_du_fournisseur_saisi(uuid, uuid) is 'Faux si cette agence (ou la cible de sa fusion) est celle d''un autre fournisseur que celui de la facture saisie à la main (191).';

-- Après un « Oui », UNE SEULE des deux compte : la facture reçue tant que la saisie n'est pas rejetée ; et la saisie, si la facture reçue compte de nouveau (saisie rejetée entre-temps).
create or replace function public.facture_meme_confirmee(p_facture_id uuid) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select exists (select 1 from public.factures_meme_confirmes c where c.autre_id = p_facture_id and public.statut_de_facture(c.manuelle_id) <> 'refusee')
      or exists (select 1 from public.factures_meme_confirmes c where c.manuelle_id = p_facture_id and public.statut_de_facture(c.autre_id) = 'acceptee')
$$;
comment on function public.facture_meme_confirmee(uuid) is 'Vrai si une personne a dit « Oui, c''est la même facture » et que l''autre facture du couple garde la place : celle-ci ne peut pas compter à côté (191).';

-- ------------------------------------------------------------------ 3. Faire compter une saisie sans PDF (corps de 189, une branche bornée)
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
  -- 191 : début de la branche
  perform public.facture_meme_verrou(array[public.fournisseur_facture_ia(p_facture_id), (select i.fournisseur_id from public.factures_identite i where i.id = p_facture_id)]);
  -- La marque est posée par factures_confirmer_meme seulement, le temps de cet appel : la personne vient de répondre « Oui » pour CETTE saisie, la question ne la retient plus.
  if coalesce(current_setting('app.oui_meme_en_cours', true), '') <> p_facture_id::text
     and public.facture_meme_a_trancher(p_facture_id) then return 'meme_facture_a_trancher'; end if;
  if public.facture_saisie_en_double(p_facture_id) then return 'saisie_en_double'; end if;
  if v_agence is not null and not public.agence_du_fournisseur_saisi(p_facture_id, v_agence) then return 'agence_autre_fournisseur'; end if;
  -- 191 : fin de la branche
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
    jsonb_build_object('quoi', 'comptage', 'origine', case when current_setting('app.oui_meme_en_cours', true) = p_facture_id::text then 'oui_meme_facture' else 'saisie_main' end, 'decision_id', v_decision));   -- 191 : l'origine dit le « Oui »
  return null;
end $$;

-- ------------------------------------------------------------------ 4. La saisie (corps de 189, deux branches bornées)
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
  -- 191 : début de la branche (une saisie et un comptage du même fournisseur passent l'un après l'autre)
  if p_facture_id is null then
    perform public.facture_meme_verrou(array[p_fournisseur_id]);
  end if;
  -- 191 : fin de la branche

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
    -- 191 : début de la branche (la vue de tous les couples n'est lue que s'il y en a un)
    v_meme := array[]::uuid[];
    if public.facture_meme_a_trancher(v_id) then
      v_meme := array(select p.autre_id from public.v_factures_meme_possible p where p.manuelle_id = v_id order by p.autre_id);
    end if;
    -- 191 : fin de la branche
    v_raison := public.facture_main_faire_compter(v_id);
    return jsonb_build_object('ok', true, 'facture_id', v_id, 'avertissements', to_jsonb(v_av),
                              'compte', v_raison is null, 'raison', v_raison, 'meme_possible', to_jsonb(v_meme));
  end if;
  -- 189 : fin de la branche
  return jsonb_build_object('ok', true, 'facture_id', v_id, 'avertissements', to_jsonb(v_av));
end $$;

-- ------------------------------------------------------------------ 5. factures_compter (corps de 189, quatre branches bornées)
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
  -- 191 : début de la branche (avant de lire les couples : une saisie du même fournisseur en cours finit d'abord)
  perform public.facture_meme_verrou(array[public.fournisseur_facture_ia(p_facture_id), (select i.fournisseur_id from public.factures_identite i where i.id = p_facture_id)]
    || array(select coalesce(c.fournisseur_id, e.fournisseur_id) from public.etablissements_fournisseur e
               left join public.etablissements_fournisseur c on c.id = e.fusionne_dans where e.id = p_etablissement_id));
  -- 191 : fin de la branche
  -- Tant qu'une personne n'a pas répondu à « C'est la même facture ? », une seule des deux factures peut compter : cette fonction refuse les DEUX côtés du couple.
  if public.facture_meme_a_trancher(p_facture_id) then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'meme_facture_a_trancher');
  end if;
  -- 189 : fin de la branche
  -- 191 : début de la branche (une personne a déjà répondu « Oui » : l'autre facture garde la place)
  if public.facture_meme_confirmee(p_facture_id) then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'meme_facture_confirmee');
  end if;
  -- 191 : fin de la branche
  if p_etablissement_id is null then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'agence_a_choisir');
  end if;
  -- Une agence inconnue (ou d'un autre espace : invisible) : refus nommé, avant toute écriture (sinon la base répondrait par une erreur brute de clé étrangère).
  if not exists (select 1 from public.etablissements_fournisseur e where e.id = p_etablissement_id) then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'agence_introuvable');
  end if;
  -- 191 : début de la branche (une saisie sans PDF n'a aucun contrôle pour l'arrêter : l'agence est celle du fournisseur saisi, comme dans factures_saisir_main)
  if public.facture_est_a_reclamer(p_facture_id) and not public.agence_du_fournisseur_saisi(p_facture_id, p_etablissement_id) then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'agence_autre_fournisseur');
  end if;
  -- 191 : fin de la branche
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
    -- 191 : début de la branche (l'agence vient de dire le fournisseur d'une facture qui n'en avait pas : la question peut naître ici ; le comptage est alors annulé)
    if public.facture_meme_a_trancher(p_facture_id) then
      raise exception 'Une question « C''est la même facture ? » attend' using errcode = 'P0001', detail = 'meme_facture_a_trancher';
    end if;
    -- 191 : fin de la branche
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
    -- 191 : début de la branche (l'agence choisie reste sur la fiche, 175 : sans elle, la question ne se verrait pas)
    if v_etat = 'P0001' and v_detail = 'meme_facture_a_trancher' then
      perform public.poser_agence_facture(p_facture_id, (select i.etablissement_id from public.factures_identite i where i.id = p_facture_id), p_etablissement_id, v_qui, v_qui_id);
    end if;
    -- 191 : fin de la branche
    if v_etat = 'P0001' and coalesce(v_detail, '') ~ '^[a-z_]{1,60}$' then
      return jsonb_build_object('comptee', false, 'deja', false, 'raison', case v_detail when 'agence_obligatoire' then 'agence_a_choisir' else v_detail end);
    end if;
    raise;
  end;
  return jsonb_build_object('comptee', true, 'deja', false, 'raison', null, 'decision_id', v_decision);
end $$;

-- ------------------------------------------------------------------ 6. « Oui, c'est la même facture » (corps de 128, trois branches bornées, et deux clés de plus dans la réponse)
create or replace function public.factures_confirmer_meme(p_manuelle_id uuid, p_autre_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_n integer; v_statut_a public.statut_facture; v_type text; v_scan public.factures_scans%rowtype; v_nouveau uuid; v_rejet jsonb;
  v_statut_m public.statut_facture; v_raison text; v_detail text;   -- 191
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
  -- 191 : début de la branche (une saisie qui compte reçoit son PDF : la routine sait maintenant le lire ; seule une saisie rejetée est refusée)
  v_statut_m := public.statut_de_facture(p_manuelle_id);
  if v_statut_m not in ('a_valider', 'acceptee') then
  -- 191 : fin de la branche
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
  -- 191 : début de la branche
  -- La saisie qui attendait cette réponse compte maintenant, AVANT de recevoir son scan : le scan affiché d'une facture décidée est le dernier arrivé avant la décision (074) ; dans
  -- l'autre ordre, le PDF lu ne s'afficherait jamais. Un refus (agence à choisir, chantier terminé...) n'annule JAMAIS le « Oui » : la réponse le nomme, la saisie reste « à traiter ».
  if v_statut_m = 'a_valider' then
    begin
      perform set_config('app.oui_meme_en_cours', p_manuelle_id::text, true);
      v_raison := public.facture_main_faire_compter(p_manuelle_id);
    exception
      when unique_violation then v_raison := 'doublon_meme_numero';
      when raise_exception then
        get stacked diagnostics v_detail = pg_exception_detail;
        if coalesce(v_detail, '') !~ '^[a-z_]{1,60}$' then raise; end if;
        v_raison := v_detail;
    end;
    perform set_config('app.oui_meme_en_cours', '', true);
  end if;
  -- 191 : fin de la branche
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
                            'autre_suivis_en_cours', coalesce((v_rejet ->> 'suivis_en_cours')::integer, 0),
                            'compte', v_raison is null, 'raison', v_raison);   -- 191 : les deux dernières clés
end $$;

-- ------------------------------------------------------------------ 7. Annuler un rejet (corps de 113, une branche bornée)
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
    -- 191 : début de la branche (elle ne revient pas compter à côté d'une autre : une question « C'est la même facture ? » ouverte, ou la même saisie refaite entre-temps)
    perform public.facture_meme_verrou(array[public.fournisseur_facture_ia(p_facture_id), (select i.fournisseur_id from public.factures_identite i where i.id = p_facture_id)]);
    if public.facture_meme_a_trancher(p_facture_id) then
      raise exception 'Une question « C''est la même facture ? » attend' using errcode = 'P0001', detail = 'meme_facture_a_trancher';
    end if;
    if public.facture_meme_confirmee(p_facture_id) then
      raise exception 'Une personne a dit que c''est la même facture' using errcode = 'P0001', detail = 'meme_facture_confirmee';
    end if;
    if public.facture_saisie_en_double(p_facture_id) then
      raise exception 'Cette facture a été saisie une autre fois' using errcode = 'P0001', detail = 'saisie_en_double';
    end if;
    -- 191 : fin de la branche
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

-- ------------------------------------------------------------------ 8. La lecture du PDF d'une saisie qui compte
-- LA condition, à un seul endroit : la routine ne lit rien d'autre sur une facture décidée.
create or replace function public.scan_du_oui_a_lire(p_scan_id uuid) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select exists (select 1 from public.factures_meme_confirmes c
                  where c.scan_id = p_scan_id
                    and exists (select 1 from public.factures_a_la_main h where h.facture_id = c.manuelle_id)
                    and public.statut_de_facture(c.manuelle_id) = 'acceptee')
     and not exists (select 1 from public.factures_scans l where l.source_nom = 'lecture:courrier' and left(l.source_ref, 36) = p_scan_id::text)
$$;
comment on function public.scan_du_oui_a_lire(uuid) is 'Vrai pour le scan du « Oui, c''est la même facture » d''une saisie à la main qui compte, tant qu''il n''est pas lu : la seule lecture permise sur une facture décidée (191).';

-- Les lignes lues de ce PDF, UNE fois. Sur le modèle de relecture_code_remplacer_lignes (140) : même rôle, même marque pour le verrou des lignes ; mais rien n'est jamais remplacé ni archivé.
create or replace function public.saisie_main_poser_lignes(p_facture_id uuid, p_lignes jsonb, p_qui text) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_scan record; v_n integer;
begin
  if current_user <> 'robot_lecture' or coalesce(current_setting('app.par_ou', true), '') <> 'robot:lecture' then
    raise exception 'Lignes d''une saisie à la main : seulement par le rôle de lecture' using errcode = 'P0001', detail = 'appel_refuse';
  end if;
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Lignes d''une saisie à la main : l''identité (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if jsonb_typeof(p_lignes) is distinct from 'array' or jsonb_array_length(p_lignes) = 0 then
    raise exception 'Lignes d''une saisie à la main : une liste de lignes est attendue' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  perform 1 from public.factures_identite i where i.id = p_facture_id for update;
  if not found or not exists (select 1 from public.factures_a_la_main h where h.facture_id = p_facture_id) then
    raise exception 'Lignes d''une saisie à la main : cette facture n''en est pas une' using errcode = 'P0001', detail = 'pas_une_saisie';
  end if;
  if public.statut_de_facture(p_facture_id) <> 'acceptee' then
    raise exception 'Lignes d''une saisie à la main : elle ne compte pas' using errcode = 'P0001', detail = 'ne_compte_pas';
  end if;
  if exists (select 1 from public.lignes_facture_lues l where l.facture_id = p_facture_id)
     or exists (select 1 from public.factures_corrections c where c.facture_id = p_facture_id and c.genre = 'ajout_ligne' and c.archive_le is null) then
    raise exception 'Lignes d''une saisie à la main : elle a déjà des lignes' using errcode = 'P0001', detail = 'lignes_deja_la';
  end if;
  -- Le scan affiché (scan_affiche_facture, 074) est la lecture du scan du « Oui », sans erreur.
  select s.id, s.source_nom, s.source_ref, s.extraction_erreur into v_scan from public.scan_affiche_facture(p_facture_id) s;
  if v_scan.source_nom is distinct from 'lecture:courrier' or v_scan.extraction_erreur is not null
     or not exists (select 1 from public.factures_meme_confirmes c where c.manuelle_id = p_facture_id and c.scan_id::text = left(v_scan.source_ref, 36)) then
    raise exception 'Lignes d''une saisie à la main : le PDF affiché n''est pas celui du « Oui »' using errcode = 'P0001', detail = 'scan_refuse';
  end if;
  perform set_config('app.relecture_code', p_facture_id::text, true);   -- la marque du verrou des lignes d'une facture décidée (140), pour cette seule écriture
  insert into public.lignes_facture_lues
    (facture_id, scan_id, position, reference_fournisseur, designation, quantite, unite, prix_unitaire_ht, remise_pct, montant_ht, taux_tva)
  select p_facture_id, v_scan.id, e.ord::integer,
         nullif(btrim(e.val ->> 'reference_fournisseur'), ''),
         e.val ->> 'designation',
         nullif(e.val ->> 'quantite', '')::numeric,
         nullif(btrim(e.val ->> 'unite'), ''),
         nullif(e.val ->> 'prix_unitaire_ht', '')::numeric,
         nullif(e.val ->> 'remise_pct', '')::numeric,
         nullif(e.val ->> 'montant_ht', '')::numeric,
         nullif(e.val ->> 'taux_tva', '')::numeric
    from jsonb_array_elements(p_lignes) with ordinality as e(val, ord);
  get diagnostics v_n = row_count;
  perform public.journaliser_modification('lignes_facture', p_facture_id, 'remplacement des lignes', p_qui, null, '[]'::jsonb,
    jsonb_build_object('quoi', 'lignes du pdf rattache', 'scan_id', v_scan.id, 'lignes', p_lignes));
  perform set_config('app.relecture_code', '', true);
  return v_n;
end $$;
comment on function public.saisie_main_poser_lignes(uuid, jsonb, text) is 'Pose, une seule fois, les lignes lues dans le PDF rattaché par « Oui » à une saisie à la main qui compte (191). Rôle de lecture seul ; ne remplace ni n''archive jamais une ligne.';

-- Les liens d'articles de ces lignes : relier_lignes_relues (140), facture par facture. LA condition « à relier » est ici et nulle part ailleurs. Une erreur n'arrête pas les autres.
-- Un article introuvable ou un lien en erreur est noté au journal et repris au plus une fois par jour (règle de 114) : jamais un essai toutes les deux minutes.
create or replace function public.relier_lignes_saisies_main(p_limite integer default 50) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid; v_r jsonb; v_non integer; v_factures integer := 0; v_erreurs integer := 0; v_etat text;
  v_qui text := coalesce(nullif(btrim(coalesce(current_setting('app.utilisateur', true), '')), ''), 'robot:routine');
begin
  if not pg_has_role(current_user, 'porte', 'member') or current_user in ('robot_lecture', 'robot_reflets', 'robot_courrier', 'indicateurs')
     or coalesce(current_setting('app.par_ou', true), '') <> 'robot:routine' then
    raise exception 'Relier les lignes des saisies à la main : seulement par la porte, voie routine' using errcode = 'P0001', detail = 'appel_refuse';
  end if;
  for v_id in
    select c.manuelle_id from public.factures_meme_confirmes c
     where exists (select 1 from public.lignes_facture_lues l
                    where l.facture_id = c.manuelle_id and l.archive_le is null and not public.designation_est_vide(l.designation)
                      and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null))
       and public.statut_de_facture(c.manuelle_id) = 'acceptee'
       and not exists (select 1 from (select public.liens_arrivee_dernier(c.manuelle_id) as d) y
                        where y.d ->> 'raison' in ('article_introuvable', 'lien_en_erreur') and (y.d ->> 'quand')::timestamptz > now() - interval '1 day')
     order by c.cree_le, c.manuelle_id
     limit greatest(1, least(coalesce(p_limite, 50), 200))
  loop
    begin
      v_r := public.relier_lignes_relues(v_id);
      if coalesce((v_r ->> 'reliees')::int, 0) > 0 then v_factures := v_factures + 1; end if;
      select count(*)::int into v_non from public.lignes_facture_lues l
       where l.facture_id = v_id and l.archive_le is null and not public.designation_est_vide(l.designation)
         and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null);
      if v_non > 0 then
        perform public.journaliser_modification('lignes_facture', v_id, 'modification', v_qui, null, null,
          jsonb_build_object('quoi', 'rattachement a l''arrivee', 'reliees', 0, 'non_reliees', v_non, 'raison', 'article_introuvable'));
      end if;
    exception when others then
      get stacked diagnostics v_etat = returned_sqlstate;
      if v_etat in ('40001', '40P01', '57014', '55P03', '25P02') then raise; end if;
      v_erreurs := v_erreurs + 1;
      select count(*)::int into v_non from public.lignes_facture_lues l
       where l.facture_id = v_id and l.archive_le is null and not public.designation_est_vide(l.designation)
         and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null);
      perform public.journaliser_modification('lignes_facture', v_id, 'modification', v_qui, null, null,
        jsonb_build_object('quoi', 'rattachement a l''arrivee', 'reliees', 0, 'non_reliees', v_non, 'raison', 'lien_en_erreur'));
    end;
  end loop;
  return jsonb_build_object('factures', v_factures, 'erreurs', v_erreurs);
end $$;
comment on function public.relier_lignes_saisies_main(integer) is 'La passe de la routine : relie aux articles les lignes du PDF rattaché par « Oui » à une saisie qui compte (191). Rend le nombre de factures reliées et en erreur.';

-- ------------------------------------------------------------------ 9. Les droits (007 redonne tout à chaque rejeu : ces « revoke » le reprennent à CHAQUE passage)
do $$
declare f text;
begin
  foreach f in array array['facture_meme_a_trancher(uuid)', 'facture_meme_verrou(uuid[])', 'facture_meme_confirmee(uuid)', 'facture_saisie_en_double(uuid)', 'agence_du_fournisseur_saisi(uuid, uuid)',
                           'facture_main_faire_compter(uuid)', 'factures_saisir_main(uuid, numeric, date, uuid, numeric, uuid, uuid)', 'factures_compter(uuid, uuid, text, uuid)',
                           'factures_confirmer_meme(uuid, uuid)', 'annuler_rejet_facture(uuid, text, text, uuid)', 'scan_du_oui_a_lire(uuid)',
                           'saisie_main_poser_lignes(uuid, jsonb, text)', 'relier_lignes_saisies_main(integer)'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
    if f not like 'saisie_main_poser_lignes%' then execute format('grant execute on function public.%s to porte', f); end if;
  end loop;
end $$;
grant execute on function public.scan_du_oui_a_lire(uuid), public.saisie_main_poser_lignes(uuid, jsonb, text) to robot_lecture;
-- Le plus petit droit qui suffit au rôle de lecture : quel scan a été rattaché à quelle saisie. Ni l'autre facture, ni la personne, ni l'heure.
grant select (espace_id, manuelle_id, scan_id) on public.factures_meme_confirmes to robot_lecture;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
