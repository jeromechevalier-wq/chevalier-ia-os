-- 161 : TOUTE FACTURE NON REJETÉE PEUT PARTIR EN NÉGOCIATION, ET COMPTE DANS SON AVOIR (machine à calculer les hausses, 22/12/2026).
-- PLAN : PAS ENCORE INSTALLÉE.
-- Décision du propriétaire (22/12/2026) : « Une facture ne peut pas être acceptée. Le terme accepter n'existe plus dans l'application. » 137 et 156 refusaient une facture choisie
-- dont le statut interne n'est pas « acceptee », et ne la comptaient pas dans l'avoir demandé. Désormais, pour une NÉGOCIATION, seule une facture REJETÉE (statut interne
-- « refusee ») est écartée ; la choisir est refusé avec son mot : facture_rejetee.
--
-- !!! UN CALCUL CHANGE : l'avoir demandé (total_euros des carnets de sorte « negociation ») compte aussi les factures pas encore comptées ailleurs (« a_valider »). Le prix de
-- référence d'une négociation (dernier prix avant la date) peut donc aussi venir d'une telle facture. Une négociation DÉJÀ réglée et PAS terminée voit son avoir changer à son
-- prochain recalcul (au plus tard au passage de nuit). Nombre concerné : scripts/161-comptage.sql, AVANT d'installer.
-- !!! LES CHIFFRES D'UNE NÉGOCIATION TERMINÉE SONT FIGÉS (décision du propriétaire, 22/12/2026). Terminée = un résultat a été noté (le carnet a sa date d'arrêt).
-- Le carnet est calculé une dernière fois quand le résultat est noté ; ensuite plus aucun recalcul ne le change (refaire_carnets_article le saute) : ni une facture qui arrive
-- après, même datée avant la date d'arrêt, ni une facture corrigée, ni une facture REJETÉE après la fin (sa ligne reste dans le carnet figé), ni le passage de nuit. Les
-- négociations terminées AVANT l'installation gardent donc leurs chiffres d'aujourd'hui (161 ne les refait pas). Remplacer le résultat (changer sa note) ne refait rien non plus.
-- UN SEUL acte le refait encore, date d'arrêt gardée : une personne change le réglage (regler_reference_negociation, critère CH-54 de 137, À TRANCHER par le propriétaire).
-- CONSÉQUENCE : un carnet terminé abîmé à la main n'est plus réparé par le passage de nuit.
-- NE CHANGENT PAS : les carnets permanents (coût des hausses depuis un 1er janvier), v_td_prix_lignes, les prix, les hausses, la vue de contrôle, les budgets.
-- NÉGOCIATION TERMINÉE (décision du propriétaire, 22/12/2026 : « une négociation qui est fermée, je ne crois pas qu'on puisse la réouvrir. Par contre, on peut en créer une nouvelle ») :
-- « À négocier » par l'ARTICLE, prix inchangé, crée une NOUVELLE négociation (avant : rien). L'ancienne décision est archivée comme quand le prix a changé : résultat, réglage, carnet et
-- journal gardés ; la nouvelle garde son prix de référence. Vaut aussi pour l'ancienne porte (decider_hausse). PAS FAIT : par une LIGNE de la facture même qui a ouvert la négociation
-- terminée, mettre_a_negocier_ligne (052, réécrite par 155) rend encore l'ancienne : refus negociation_terminee.
-- Exemple à 100 € : 1 unité à 100 €, puis une facture pas encore comptée de 2 unités à 110 € : prix de référence 100 €, avoir 20 €.
-- Restent refusés avec facture_sans_cet_article : facture d'un autre article ou d'un autre espace, avoir, facture de test, facture datée dans le futur, doublon possible en attente.
-- LIMITES : (a) ouvrir par l'ARTICLE demande encore un achat compté sur la période (aucun_achat, 060) ; (b) une facture en attente arrivée en double (même fournisseur, même numéro qu'une autre non rejetée : la vue des doublons possibles de 074) ne compte PAS et ne peut pas être choisie (facture_sans_cet_article) ; deux factures déjà comptées en double comptent toujours deux fois, comme avant 161 ;
-- (c) une facture lue par un robot entre dans l'avoir quand ses lignes sont reliées (routine de 114, toutes les 2 minutes), sinon au passage de nuit.
--
-- Ce que fait ce fichier :
--   1. Deux fonctions neuves, lecture seule : negociation_achats_article (les achats d'une négociation) et negociation_reglee (l'article a-t-il une négociation réglée ?).
--   2. Dix fonctions redéfinies MOT POUR MOT sauf les lignes « 161 » (et la phrase interne d'un refus) : decider_hausse (060), suggerer_negociation (156), carnets_passage_du_jour (146) et,
--      de 137 :
--      regler_reference_negociation, refaire_carnets_article, carnets_refaire_factures, carnets_apres_ajout, carnets_apres_modification, carnets_apres_lien(_modifie).
--
-- MODIFIE DES DONNÉES EXISTANTES : aucune ligne à l'installation ; ensuite, les carnets de négociation (résultats calculés) se refont comme dit plus haut. Aucune facture touchée.
-- Aucune table, colonne ni vue ; aucun « security definer ».
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 137 (qui suit 060), 146 et 156. Marche avec ou sans 155. Rejouable.
-- PIÈGE DU REJEU : après un rejeu de 060, 137, 146, 156 ou 007 (droits) : REJOUER 161.
-- Retour arrière : scripts/161-revenir.sql (remet les dix corps d'avant ; les négociations déjà ouvertes restent).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.regler_reference_negociation(uuid, uuid, date, numeric, text, text, uuid)') is null then
    raise exception '161 demande la migration 137 (carnets du coût des hausses)';
  end if;
  if position('146' in (select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.carnets_passage_du_jour(integer)'))) = 0 then
    raise exception '161 demande la migration 146 (reprise des carnets par espace)';
  end if;
  if to_regprocedure('public.suggerer_negociation(uuid, uuid, date, numeric, text)') is null then
    raise exception '161 demande la migration 156 (ouvrir une négociation)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les achats d'une négociation
create or replace function public.negociation_reglee(p_article_fournisseur_id uuid) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select exists (select 1 from public.negociations_references n join public.decisions_hausses d on d.id = n.decision_id and d.espace_id = n.espace_id
                  where n.espace_id = public.espace_courant() and n.archive_le is null and d.archive_le is null and d.article_fournisseur_id = p_article_fournisseur_id)
$$;
comment on function public.negociation_reglee(uuid) is 'Lecture seule : cet article a une négociation en vigueur avec une date de référence (donc un carnet de négociation à tenir à jour).';

-- Les achats comptés (carnets_achats_article, 137) PLUS les lignes de l'article sur les factures « a_valider » : mêmes conditions que 137, sauf le statut.
-- Ligne pas encore reliée à son article : prise seulement sur la facture choisie (p_facture_id) ou sur celle d'une négociation réglée, par l'article que donne
-- v_lignes_prix_reference (la vue de l'alerte de prix) : la règle n'est pas recopiée. Facture choisie rejetée : facture_rejetee.
create or replace function public.negociation_achats_article(p_article_fournisseur_id uuid, p_facture_id uuid default null) returns jsonb
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_espace text := public.espace_courant(); v_achats jsonb := public.carnets_achats_article(p_article_fournisseur_id); v_choisies uuid[]; v_factures uuid[]; v_plus jsonb;
begin
  if p_facture_id is not null and public.statut_de_facture(p_facture_id) = 'refusee'
     and exists (select 1 from public.factures_identite i where i.id = p_facture_id and i.espace_id = v_espace) then
    raise exception 'Cette facture est rejetée' using errcode = 'P0001', detail = 'facture_rejetee';
  end if;
  select coalesce(array_agg(n.facture_id), '{}') || p_facture_id into v_choisies
    from public.negociations_references n join public.decisions_hausses d on d.id = n.decision_id and d.espace_id = n.espace_id
   where n.espace_id = v_espace and n.archive_le is null and d.archive_le is null and d.article_fournisseur_id = p_article_fournisseur_id and n.facture_id is not null;
  select coalesce(array_agg(i.id), '{}') into v_factures
    from public.factures_identite i
   where i.espace_id = v_espace and public.statut_de_facture(i.id) = 'a_valider'
     -- Jamais en double : une facture en attente qui porte le numéro d'une AUTRE facture non rejetée du même fournisseur (v_factures_doublons_possibles, 074) ne compte pas.
     and not exists (select 1 from public.v_factures_doublons_possibles x where x.facture_id = i.id and public.statut_de_facture(x.autre_facture_id) <> 'refusee')
     and i.id = any (array(select ll.facture_id
                             from public.lignes_facture_articles la
                             join public.lignes_facture_lues ll on ll.id = la.ligne_id and ll.espace_id = la.espace_id and ll.archive_le is null
                            where la.espace_id = v_espace and la.article_fournisseur_id = p_article_fournisseur_id and la.archive_le is null) || v_choisies);
  if cardinality(v_factures) = 0 then return v_achats; end if;
  with f as materialized (
    select v.facture_id, v.date_ref from public.v_td_factures v
     where v.facture_id = any (v_factures) and v.type_document = 'facture' and not v.date_future
  ), l as materialized (
    select l0.id, l0.facture_id, l0."position", l0.quantite, l0.montant_ht, l0.unite_normalisee, l0.article_fournisseur_id
      from public.lignes_facture l0
     where l0.facture_id = any (v_factures) and l0.quantite > 0 and l0.montant_ht > 0
       and (l0.article_fournisseur_id = p_article_fournisseur_id or (l0.article_fournisseur_id is null and l0.facture_id = any (v_choisies)))
  )
  select jsonb_agg(jsonb_build_object('ligne_id', l.id, 'facture_id', f.facture_id, 'date_achat', f.date_ref, 'arrivee', i.cree_le, 'position', l."position",
                                      'quantite', l.quantite, 'montant_ht', l.montant_ht, 'unite', l.unite_normalisee))
    into v_plus
    from l join f on f.facture_id = l.facture_id join public.factures_identite i on i.id = f.facture_id
   where l.article_fournisseur_id is not null
      or exists (select 1 from public.v_lignes_prix_reference x where x.facture_id = l.facture_id and x.ligne_id = l.id and x.article_fournisseur_id = p_article_fournisseur_id);
  return v_achats || coalesce(v_plus, '[]'::jsonb);
end $$;
comment on function public.negociation_achats_article(uuid, uuid) is 'Lecture seule : les achats d''un article qui comptent dans l''avoir d''une négociation : toutes les factures sauf les rejetées, les avoirs, les tests et les dates futures.';

-- ------------------------------------------------------------------ 1 bis. Une négociation terminée : en créer une nouvelle (060)
create or replace function public.decider_hausse(p_article_fournisseur_id uuid, p_decision text, p_date_prix_vu date, p_prix_vu numeric,
                                                 p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_e record; v_d public.decisions_hausses%rowtype; v_p public.decisions_hausses%rowtype; v_trouve boolean; v_id uuid; v_garde uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Décision sur une hausse : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_decision is null or not (p_decision = any (public.liste_decisions_hausse())) then
    raise exception 'Décision inconnue (Acceptée, À négocier ou Changer de fournisseur)' using errcode = 'P0001', detail = 'decision_inconnue';
  end if;
  -- Deux décisions du même article passent l'une après l'autre.
  perform pg_advisory_xact_lock(hashtextextended('hausse:' || public.espace_obligatoire() || ':' || p_article_fournisseur_id::text, 0));
  perform 1 from public.articles_fournisseur a where a.id = p_article_fournisseur_id;
  if not found then
    raise exception 'Article introuvable' using errcode = 'P0001', detail = 'article_introuvable';
  end if;
  select e.* into v_e from public.v_hausses_etat e where e.article_fournisseur_id = p_article_fournisseur_id;
  -- 060 : « À négocier » se décide sur TOUT article acheté sur la période (hausse, baisse ou prix stable) ; « Acceptée » et « Changer de fournisseur » restent réservées aux hausses.
  if not found then
    raise exception 'Aucun achat de cet article sur la période' using errcode = 'P0001', detail = 'aucun_achat';
  end if;
  if not v_e.en_hausse and p_decision <> 'a_negocier' then
    raise exception 'Ce prix n''est plus en hausse sur 12 mois' using errcode = 'P0001', detail = 'pas_en_hausse';
  end if;
  if p_date_prix_vu is distinct from v_e.date_dernier or p_prix_vu is null
     or abs(round(v_e.prix_dernier, 4) - round(p_prix_vu, 4)) > 0.0001 then
    raise exception 'Le prix a changé depuis l''affichage' using errcode = 'P0001', detail = 'prix_change';
  end if;
  select d.* into v_d from public.decisions_hausses d
   where d.article_fournisseur_id = p_article_fournisseur_id and d.archive_le is null
   for update;
  v_trouve := found;
  if v_trouve and v_d.decision = p_decision and not v_e.a_traiter
     -- 161 : une négociation TERMINÉE (résultat noté) ne se rouvre pas : une NOUVELLE est créée, l'ancienne passe à l'historique avec son résultat et son carnet.
     and not (p_decision = 'a_negocier' and exists (select 1 from public.resultats_decisions r where r.decision_id = v_d.id and r.archive_le is null)) then
    return v_d.id;   -- double clic : rien d'écrit
  end if;
  -- 052 : « À négocier » garde le prix de référence d'avant (le porteur de la décision en cours), si les unités se comparent (même référence, même coefficient).
  v_garde := null;
  if p_decision = 'a_negocier' and v_trouve then
    select p.* into v_p from public.decisions_hausses p where p.id = public.porteur_reference(v_d.id);
    if found and v_p.article_reference_id is not distinct from v_e.article_reference_id and v_p.coefficient_decision is not distinct from v_e.coefficient then
      v_garde := v_p.id;
    end if;
  end if;
  if v_trouve then
    perform set_config('app.archivage_hausse', v_d.id::text, true);
    update public.decisions_hausses set archive_le = now() where id = v_d.id;
    perform set_config('app.archivage_hausse', '', true);
    perform public.journaliser_modification('decisions_hausses', v_d.id, 'archiver', p_qui, p_qui_id, to_jsonb(v_d),
      jsonb_build_object('raison', 'nouvelle décision'));
  end if;
  perform set_config('app.hausse_par_fonction', 'oui', true);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, article_reference_id, coefficient_decision,
                                        decide_par, decide_par_id, remplace_id, reference_gardee_decision_id)
  values (p_article_fournisseur_id, p_decision, v_e.prix_dernier, v_e.date_dernier, v_e.article_reference_id, v_e.coefficient,
          btrim(p_qui), p_qui_id, case when v_trouve then v_d.id end, v_garde)
  returning id into v_id;
  perform set_config('app.hausse_par_fonction', '', true);
  perform public.journaliser_modification('decisions_hausses', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('article_fournisseur_id', p_article_fournisseur_id, 'decision', p_decision, 'prix_decision', v_e.prix_dernier,
                       'date_prix_decision', v_e.date_dernier, 'variation_pct', v_e.variation_pct, 'remplace_id', case when v_trouve then v_d.id end));
  return v_id;
end $$;

-- ------------------------------------------------------------------ 2. Proposer (156)
create or replace function public.suggerer_negociation(p_article_fournisseur_id uuid, p_facture_id uuid default null, p_date_reference date default null,
                                                       p_prix_tape numeric default null, p_origine_tape text default null) returns jsonb
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_obligatoire(); v_achats jsonb; v_facture uuid; v_date_facture date; v_date date; v_par text; v_origine text; v_e jsonb;
begin
  if p_prix_tape is not null and p_prix_tape <= 0 then
    raise exception 'Le prix de référence tapé doit être plus grand que 0' using errcode = 'P0001', detail = 'prix_invalide';
  end if;
  v_origine := case when p_prix_tape is null then null else coalesce(nullif(btrim(p_origine_tape), ''), 'tape') end;
  if v_origine is not null and v_origine not in ('tape', 'prix_convenu') then
    raise exception 'Origine du prix inconnue (tape ou prix_convenu)' using errcode = 'P0001', detail = 'origine_invalide';
  end if;
  perform 1 from public.articles_fournisseur a where a.id = p_article_fournisseur_id and a.espace_id = v_espace;
  if not found then
    raise exception 'Article introuvable' using errcode = 'P0001', detail = 'article_introuvable';
  end if;
  v_achats := public.negociation_achats_article(p_article_fournisseur_id, p_facture_id);   -- 161

  if p_facture_id is not null then
    v_facture := p_facture_id;
    v_par := 'personne';
  elsif p_date_reference is not null then
    select a.facture_id into v_facture from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date, arrivee timestamptz)
     where a.date_achat >= p_date_reference order by a.date_achat, a.arrivee, a.facture_id limit 1;
    if not found then
      raise exception 'Aucun achat de cet article depuis le %', to_char(p_date_reference, 'DD/MM/YY') using errcode = 'P0001', detail = 'aucun_achat_depuis';
    end if;
    v_par := 'date';
  else
    select a.facture_id into v_facture
      from public.v_hausses_passage p
      join public.v_hausses_etat e on e.article_fournisseur_id = p.article_fournisseur_id and e.en_hausse
      join lateral jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date, arrivee timestamptz) on a.date_achat = p.date_passage
     where p.article_fournisseur_id = p_article_fournisseur_id
     order by a.arrivee desc, a.facture_id desc limit 1;
    if not found then
      return jsonb_build_object('cas', 'aucune_hausse', 'facture_id', null, 'facture_reliee_par', null, 'date_reference', null, 'prix_reference', null, 'origine_reference', null,
                                'reference_date', null, 'unite', null, 'total_euros', null, 'etat', null, 'nb_achats', null, 'nb_hors_unite', null);
    end if;
  end if;

  select a.date_achat into v_date_facture from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date) where a.facture_id = v_facture limit 1;
  if not found then
    raise exception 'Cette facture ne peut pas servir à négocier cet article' using errcode = 'P0001', detail = 'facture_sans_cet_article';
  end if;
  if p_date_reference > v_date_facture then
    raise exception 'La date de référence est après la facture confirmée (%)', v_date_facture using errcode = 'P0001', detail = 'date_facture_differente';
  end if;
  v_date := coalesce(p_date_reference, (public.carnets_suggestion_negociation(v_achats, v_facture) ->> 'date_reference')::date, v_date_facture);   -- règle T5
  v_e := public.carnets_calculer(v_achats, 'negociation', v_date, null, p_prix_tape, v_origine, v_facture) -> 'entete';
  return jsonb_build_object('cas', 'proposition', 'facture_id', v_facture, 'facture_reliee_par', v_par, 'date_reference', v_date,
                            'prix_reference', v_e -> 'prix_reference', 'origine_reference', v_e -> 'origine_reference', 'reference_date', v_e -> 'reference_date',
                            'unite', v_e -> 'unite_normalisee', 'total_euros', v_e -> 'total_euros', 'etat', v_e -> 'etat',
                            'nb_achats', v_e -> 'nb_achats', 'nb_hors_unite', v_e -> 'nb_hors_unite');
end $$;

-- ------------------------------------------------------------------ 3. Régler (137)
create or replace function public.regler_reference_negociation(p_decision_id uuid, p_facture_id uuid, p_date_reference date, p_prix_tape numeric,
                                                               p_origine_tape text, p_qui text, p_qui_id uuid default null) returns jsonb
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_obligatoire(); v_d public.decisions_hausses%rowtype; v_achats jsonb; v_date date; v_facture uuid; v_par text;
  v_date_facture date; v_origine text; v_avant public.negociations_references%rowtype; v_trouve boolean; v_id uuid; v_c public.carnets_hausses%rowtype;
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Ce réglage se fait à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if char_length(btrim(coalesce(p_qui, ''))) = 0 or not public.est_personne_valide(btrim(p_qui)) then
    raise exception 'Réglage d''une négociation : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_prix_tape is not null and p_prix_tape <= 0 then
    raise exception 'Le prix de référence tapé doit être plus grand que 0' using errcode = 'P0001', detail = 'prix_invalide';
  end if;
  v_origine := case when p_prix_tape is null then null else coalesce(nullif(btrim(p_origine_tape), ''), 'tape') end;
  if v_origine is not null and v_origine not in ('tape', 'prix_convenu') then
    raise exception 'Origine du prix inconnue (tape ou prix_convenu)' using errcode = 'P0001', detail = 'origine_invalide';
  end if;
  select d.* into v_d from public.decisions_hausses d
   where d.id = p_decision_id and d.espace_id = v_espace and d.decision = 'a_negocier' and d.archive_le is null;
  if not found then
    raise exception 'Négociation introuvable (ou déjà remplacée)' using errcode = 'P0001', detail = 'decision_introuvable';
  end if;
  -- Même verrou que decider_hausse (060), pris AVANT celui des carnets.
  perform pg_advisory_xact_lock(hashtextextended('hausse:' || v_espace || ':' || v_d.article_fournisseur_id::text, 0));
  perform 1 from public.decisions_hausses d where d.id = p_decision_id and d.espace_id = v_espace and d.archive_le is null;
  if not found then
    raise exception 'Négociation introuvable (ou déjà remplacée)' using errcode = 'P0001', detail = 'decision_introuvable';
  end if;
  v_achats := public.negociation_achats_article(v_d.article_fournisseur_id, p_facture_id);   -- 161
  if p_facture_id is not null then
    select a.date_achat into v_date_facture from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date) where a.facture_id = p_facture_id limit 1;
    if not found then
      raise exception 'Cette facture ne peut pas servir à négocier cet article' using errcode = 'P0001', detail = 'facture_sans_cet_article';
    end if;
    if p_date_reference is not null and p_date_reference > v_date_facture then
      raise exception 'La date de référence est après la facture confirmée (%)', v_date_facture using errcode = 'P0001', detail = 'date_facture_differente';
    end if;
    -- Règle T5 : sans date donnée, la date suggérée.
    v_date := coalesce(p_date_reference, (public.carnets_suggestion_negociation(v_achats, p_facture_id) ->> 'date_reference')::date, v_date_facture);
    v_facture := p_facture_id;
    v_par := 'personne';
  else
    if p_date_reference is null then
      raise exception 'Une date de référence ou une facture est obligatoire' using errcode = 'P0001', detail = 'date_obligatoire';
    end if;
    v_date := p_date_reference;
    select a.facture_id into v_facture from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date, arrivee timestamptz)
     where a.date_achat >= v_date order by a.date_achat, a.arrivee, a.facture_id limit 1;
    if not found then
      raise exception 'Aucun achat de cet article depuis le %', to_char(v_date, 'DD/MM/YY') using errcode = 'P0001', detail = 'aucun_achat_depuis';
    end if;
    v_par := 'date';
  end if;

  select n.* into v_avant from public.negociations_references n where n.decision_id = p_decision_id and n.espace_id = v_espace and n.archive_le is null for update;
  v_trouve := found;
  if v_trouve then
    perform set_config('app.archivage_reference', v_avant.id::text, true);
    update public.negociations_references set archive_le = now() where id = v_avant.id;
    perform set_config('app.archivage_reference', '', true);
  end if;
  perform set_config('app.reference_par_fonction', 'oui', true);
  insert into public.negociations_references (decision_id, date_reference, prix_tape, origine_tape, facture_id, facture_reliee_par, decide_par, decide_par_id, remplace_id)
  values (p_decision_id, v_date, p_prix_tape, v_origine, v_facture, v_par, btrim(p_qui), p_qui_id, case when v_trouve then v_avant.id end)
  returning id into v_id;
  perform set_config('app.reference_par_fonction', '', true);

  perform set_config('app.negociation_reglage', p_decision_id::text, true);   -- 161 : le réglage d'une personne refait le carnet, même figé (CH-54 de 137)
  perform public.refaire_carnets_article(v_d.article_fournisseur_id);
  perform set_config('app.negociation_reglage', '', true);   -- 161
  select c.* into v_c from public.carnets_hausses c where c.espace_id = v_espace and c.sorte = 'negociation' and c.decision_id = p_decision_id and c.archive_le is null;
  return jsonb_build_object('carnet_id', v_c.id, 'date_reference', v_date, 'facture_id', v_facture, 'facture_reliee_par', v_par, 'prix_reference', v_c.prix_reference,
                            'origine_reference', v_c.origine_reference, 'total_euros', v_c.total_euros, 'etat', v_c.etat);
end $$;

-- ------------------------------------------------------------------ 4. Refaire les carnets d'un article (137)
create or replace function public.refaire_carnets_article(p_article_fournisseur_id uuid) returns text
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_courant();
  v_achats jsonb; v_negociation jsonb; v_calc jsonb; v_change boolean := false; r record; e record;
  v_annee integer := extract(year from (now() at time zone 'Europe/Paris'))::integer;
  v_premier integer; v_ancien integer; v_debut integer; v_id uuid; v_maj integer; v_arch integer; v_ajout integer; v_neuf boolean;
  v_etat text; v_message text; v_detail text;
begin
  begin
    perform pg_advisory_xact_lock(hashtextextended('carnets_hausses|' || coalesce(v_espace, '') || '|' || coalesce(p_article_fournisseur_id::text, ''), 0));
    if p_article_fournisseur_id is null or v_espace is null
       or not exists (select 1 from public.articles_fournisseur a where a.id = p_article_fournisseur_id and a.espace_id = v_espace) then
      raise exception 'Carnets : l''article % n''est pas dans l''espace posé (%)', p_article_fournisseur_id, coalesce(v_espace, 'aucun') using errcode = 'P0001';
    end if;
    v_achats := public.carnets_achats_article(p_article_fournisseur_id);
    perform set_config('app.carnets_rangement', '1', true);

    if public.carnets_archiver_negociation(p_article_fournisseur_id) > 0 then v_change := true; end if;   -- règle T7

    -- Complément de T3 : un achat daté avant le plancher (date sans doute mal lue) ne fait naître aucun carnet permanent ; la vue de contrôle le montre.
    select min(extract(year from a.date_achat))::integer into v_premier from jsonb_to_recordset(v_achats) a(date_achat date)
     where extract(year from a.date_achat) >= public.carnets_annee_plancher();
    select min(extract(year from c.date_depart))::integer into v_ancien
      from public.carnets_hausses c
     where c.espace_id = v_espace and c.article_fournisseur_id = p_article_fournisseur_id and c.sorte = 'annuel' and c.archive_le is null;
    v_debut := case when v_premier is null then v_ancien else least(public.carnets_premiere_annee(v_premier), v_ancien) end;   -- règle T3 ; least ignore un vide

    for r in
      select 'annuel'::text as sorte, make_date(y, 1, 1) as date_depart, null::uuid as decision_id, null::date as date_arret,
             null::numeric as prix_tape, null::text as origine_tape, null::uuid as facture_id
        from generate_series(v_debut, v_annee) y
       where v_debut is not null
      union all
      select 'negociation', n.date_reference, n.decision_id, public.carnets_date_arret(n.decision_id), n.prix_tape, n.origine_tape, n.facture_id   -- règle T2
        from public.negociations_references n
        join public.decisions_hausses d on d.id = n.decision_id and d.espace_id = n.espace_id
       where n.espace_id = v_espace and n.archive_le is null and d.archive_le is null and d.article_fournisseur_id = p_article_fournisseur_id
       order by 1, 2, 3
    loop
      -- 161 : FIGÉ. Une négociation terminée (son carnet porte déjà sa date d'arrêt) n'est plus recalculée, sauf par le réglage d'une personne. On regarde le CARNET, pas
      -- le résultat : pendant qu'un résultat est remplacé (l'ancien archivé, le nouveau pas encore écrit), le carnet reste figé.   -- 161
      if r.sorte = 'negociation'   -- 161
         and coalesce(current_setting('app.negociation_reglage', true), '') <> r.decision_id::text   -- 161
         and exists (select 1 from public.carnets_hausses c   -- 161
                      where c.espace_id = v_espace and c.archive_le is null and c.sorte = 'negociation' and c.decision_id = r.decision_id and c.date_arret is not null) then   -- 161
        continue;   -- 161
      end if;   -- 161
      -- 161 : l'avoir d'une négociation compte toutes les factures non rejetées ; les carnets permanents gardent leurs achats d'avant.
      if r.sorte = 'negociation' and v_negociation is null then v_negociation := public.negociation_achats_article(p_article_fournisseur_id); end if;
      v_calc := public.carnets_calculer(case when r.sorte = 'negociation' then v_negociation else v_achats end, r.sorte, r.date_depart, r.date_arret, r.prix_tape, r.origine_tape, r.facture_id);
      select x.* into e from jsonb_to_record(v_calc -> 'entete') x(
        unite_normalisee text, prix_reference numeric, origine_reference text, reference_ligne_id uuid, reference_facture_id uuid, reference_date date, etat text, total_euros numeric,
        total_quantite numeric, depense_ht numeric, dernier_prix numeric, date_dernier_achat date, pourcentage numeric, nb_achats integer, nb_hors_unite integer);
      v_id := null;
      select c.id into v_id from public.carnets_hausses c
       where c.espace_id = v_espace and c.archive_le is null and c.sorte = r.sorte
         and ((r.sorte = 'annuel' and c.article_fournisseur_id = p_article_fournisseur_id and c.date_depart = r.date_depart)
              or (r.sorte = 'negociation' and c.decision_id = r.decision_id));
      v_neuf := v_id is null;
      v_maj := 0;
      if v_neuf then
        insert into public.carnets_hausses (article_fournisseur_id, sorte, date_depart, decision_id, date_arret, unite_normalisee, prix_reference, origine_reference,
                                            reference_ligne_id, reference_facture_id, reference_date, etat, total_euros, total_quantite, depense_ht, dernier_prix, date_dernier_achat,
                                            pourcentage, nb_achats, nb_hors_unite, refait_le)
        values (p_article_fournisseur_id, r.sorte, r.date_depart, r.decision_id, r.date_arret, e.unite_normalisee, e.prix_reference, e.origine_reference,
                e.reference_ligne_id, e.reference_facture_id, e.reference_date, e.etat, e.total_euros, e.total_quantite, e.depense_ht, e.dernier_prix, e.date_dernier_achat,
                e.pourcentage, e.nb_achats, e.nb_hors_unite, clock_timestamp())
        returning id into v_id;
      else
        update public.carnets_hausses c
           set date_depart = r.date_depart, date_arret = r.date_arret, unite_normalisee = e.unite_normalisee, prix_reference = e.prix_reference,
               origine_reference = e.origine_reference, reference_ligne_id = e.reference_ligne_id, reference_facture_id = e.reference_facture_id, reference_date = e.reference_date, etat = e.etat,
               total_euros = e.total_euros, total_quantite = e.total_quantite, depense_ht = e.depense_ht, dernier_prix = e.dernier_prix,
               date_dernier_achat = e.date_dernier_achat, pourcentage = e.pourcentage, nb_achats = e.nb_achats, nb_hors_unite = e.nb_hors_unite,
               refait_le = clock_timestamp()
         where c.id = v_id and c.espace_id = v_espace
           and (c.date_depart, c.date_arret, c.unite_normalisee, c.prix_reference, c.origine_reference, c.reference_ligne_id, c.reference_facture_id, c.reference_date, c.etat,
                c.total_euros, c.total_quantite, c.depense_ht, c.dernier_prix, c.date_dernier_achat, c.pourcentage, c.nb_achats, c.nb_hors_unite)
               is distinct from
               (r.date_depart, r.date_arret, e.unite_normalisee, e.prix_reference, e.origine_reference, e.reference_ligne_id, e.reference_facture_id, e.reference_date, e.etat,
                e.total_euros, e.total_quantite, e.depense_ht, e.dernier_prix, e.date_dernier_achat, e.pourcentage::numeric(12,2), e.nb_achats, e.nb_hors_unite);
        get diagnostics v_maj = row_count;
      end if;
      -- Les lignes : on archive d'abord celles qui ne sont plus dans le calcul, on ajoute ensuite celles qui manquent (cet ordre respecte l'index unique).
      update public.carnets_hausses_lignes l set archive_le = now()
       where l.espace_id = v_espace and l.carnet_id = v_id and l.archive_le is null
         and not exists (select 1 from jsonb_to_recordset(v_calc -> 'lignes') x(ligne_id uuid, facture_id uuid, date_achat date, facture_arrivee_le timestamptz,
                                  quantite numeric, montant_ht numeric, prix_paye numeric, unite_normalisee text, compte boolean, raison text, ecart_unitaire numeric, montant numeric)
                          where x.ligne_id = l.ligne_id
                            and (x.facture_id, x.date_achat, x.facture_arrivee_le, x.quantite, x.montant_ht, x.prix_paye, x.unite_normalisee, x.compte, x.raison, x.ecart_unitaire, x.montant)
                                is not distinct from
                                (l.facture_id, l.date_achat, l.facture_arrivee_le, l.quantite, l.montant_ht, l.prix_paye, l.unite_normalisee, l.compte, l.raison, l.ecart_unitaire, l.montant));
      get diagnostics v_arch = row_count;
      insert into public.carnets_hausses_lignes (carnet_id, ligne_id, facture_id, date_achat, facture_arrivee_le, quantite, montant_ht, prix_paye, unite_normalisee,
                                                 compte, raison, ecart_unitaire, montant)
      select v_id, x.ligne_id, x.facture_id, x.date_achat, x.facture_arrivee_le, x.quantite, x.montant_ht, x.prix_paye, x.unite_normalisee, x.compte, x.raison,
             x.ecart_unitaire, x.montant
        from jsonb_to_recordset(v_calc -> 'lignes') x(ligne_id uuid, facture_id uuid, date_achat date, facture_arrivee_le timestamptz,
               quantite numeric, montant_ht numeric, prix_paye numeric, unite_normalisee text, compte boolean, raison text, ecart_unitaire numeric, montant numeric)
       where not exists (select 1 from public.carnets_hausses_lignes l
                          where l.espace_id = v_espace and l.carnet_id = v_id and l.archive_le is null and l.ligne_id = x.ligne_id);
      get diagnostics v_ajout = row_count;
      if v_arch + v_ajout > 0 and v_maj = 0 and not v_neuf then
        update public.carnets_hausses c set refait_le = clock_timestamp() where c.id = v_id and c.espace_id = v_espace;
      end if;
      if v_neuf or v_maj > 0 or v_arch + v_ajout > 0 then v_change := true; end if;
    end loop;
    perform set_config('app.carnets_rangement', '', true);
    return case when v_change then 'refait' else 'inchange' end;
  exception when others then
    perform set_config('app.carnets_rangement', '', true);
    get stacked diagnostics v_etat = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail;
    -- Interblocage, sérialisation, verrou non obtenu, annulation, délai dépassé : rendus tels quels (l'appelant recommence).
    if v_etat like '40%' or v_etat in ('55P03', '57014') or v_detail = 'carnet_non_refait' then
      raise;
    end if;
    raise exception 'Les carnets du coût des hausses n''ont pas pu être refaits (%) : l''écriture est annulée', v_message
      using errcode = 'P0001', detail = 'carnet_non_refait', hint = 'cause : ' || v_etat || ' ; article ' || coalesce(p_article_fournisseur_id::text, '?');
  end;
end $$;

-- ------------------------------------------------------------------ 5. Quand une facture change (137)
create or replace function public.carnets_refaire_factures(p_factures uuid[], p_decision boolean) returns void
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_f uuid; v_a uuid; v_acceptee boolean; v_statut public.statut_facture; v_articles uuid[] := '{}'; v_x uuid[];
begin
  for v_f in select distinct f from unnest(p_factures) f where f is not null order by 1 loop
    v_statut := public.statut_de_facture(v_f);
    v_acceptee := v_statut = 'acceptee';
    if v_statut = 'refusee' and not p_decision then continue; end if;   -- sortie rapide (161 : seulement pour une facture rejetée)
    select coalesce(array_agg(distinct s.a), '{}') into v_x
      from (select la.article_fournisseur_id as a
              from public.lignes_facture_lues ll
              join public.lignes_facture_articles la on la.ligne_id = ll.id and la.espace_id = ll.espace_id and la.archive_le is null
             where v_statut <> 'refusee' and ll.facture_id = v_f and ll.archive_le is null
               and (v_acceptee or public.negociation_reglee(la.article_fournisseur_id))   -- 161 : pas encore comptée : seulement les articles en négociation
            union
            select c.article_fournisseur_id
              from public.carnets_hausses_lignes l
              join public.carnets_hausses c on c.id = l.carnet_id and c.espace_id = l.espace_id
             where l.facture_id = v_f and l.archive_le is null) s;
    v_articles := v_articles || v_x;
  end loop;
  for v_a in select distinct a from unnest(v_articles) a order by 1 loop
    perform public.refaire_carnets_article(v_a);
  end loop;
end $$;

create or replace function public.carnets_apres_ajout() returns trigger
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_ids uuid[];
begin
  -- Sous un rôle de robot : rien (voir « SOUS UN RÔLE DE ROBOT » plus haut).
  if current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                               and pg_has_role(current_user, r.oid, 'USAGE'))) then
    return null;
  end if;
  -- Sortie rapide ICI (et non dans une fonction appelée) : un robot qui écrit une facture « à valider » n'appelle ainsi aucune fonction neuve.
  v_ids := array(select distinct n.facture_id from nouvelles n where n.facture_id is not null and public.statut_de_facture(n.facture_id) <> 'refusee');
  if cardinality(v_ids) = 0 then return null; end if;
  perform public.carnets_refaire_factures(v_ids, false);
  return null;
end $$;

create or replace function public.carnets_apres_modification() returns trigger
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_ids uuid[];
begin
  -- Sous un rôle de robot : rien (voir « SOUS UN RÔLE DE ROBOT » plus haut).
  if current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                               and pg_has_role(current_user, r.oid, 'USAGE'))) then
    return null;
  end if;
  v_ids := array(select x.f from (select n.facture_id as f from nouvelles n union select o.facture_id from anciennes o) x
                  where x.f is not null and public.statut_de_facture(x.f) <> 'refusee');
  if cardinality(v_ids) = 0 then return null; end if;
  perform public.carnets_refaire_factures(v_ids, false);
  return null;
end $$;

create or replace function public.carnets_apres_lien() returns trigger
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_a uuid;
begin
  -- Sous un rôle de robot : rien (voir « SOUS UN RÔLE DE ROBOT » plus haut).
  if current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                               and pg_has_role(current_user, r.oid, 'USAGE'))) then
    return null;
  end if;
  for v_a in select distinct x.article_fournisseur_id
               from (select n.ligne_id, n.article_fournisseur_id from nouvelles n) x
               join public.lignes_facture_lues ll on ll.id = x.ligne_id
              where public.statut_de_facture(ll.facture_id) = 'acceptee'
                 or (public.statut_de_facture(ll.facture_id) <> 'refusee' and public.negociation_reglee(x.article_fournisseur_id))   -- 161
              order by 1 loop
    perform public.refaire_carnets_article(v_a);
  end loop;
  return null;
end $$;

create or replace function public.carnets_apres_lien_modifie() returns trigger
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_a uuid;
begin
  -- Sous un rôle de robot : rien (voir « SOUS UN RÔLE DE ROBOT » plus haut).
  if current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                               and pg_has_role(current_user, r.oid, 'USAGE'))) then
    return null;
  end if;
  for v_a in select distinct x.article_fournisseur_id
               from (select n.ligne_id, n.article_fournisseur_id from nouvelles n union select o.ligne_id, o.article_fournisseur_id from anciennes o) x
               join public.lignes_facture_lues ll on ll.id = x.ligne_id
              where public.statut_de_facture(ll.facture_id) = 'acceptee'
                 or (public.statut_de_facture(ll.facture_id) <> 'refusee' and public.negociation_reglee(x.article_fournisseur_id))   -- 161
              order by 1 loop
    perform public.refaire_carnets_article(v_a);
  end loop;
  return null;
end $$;

-- ------------------------------------------------------------------ 6. Le passage du jour (146)
create or replace function public.carnets_passage_du_jour(p_lot integer default 200) returns jsonb
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_obligatoire(); v_ids uuid[]; v_a uuid; v_n integer := 0; v_t integer := 0; v_lot integer := greatest(coalesce(p_lot, 200), 1);
  v_janvier date := make_date(extract(year from (now() at time zone 'Europe/Paris'))::integer, 1, 1);
begin
  select coalesce(array_agg(s.x order by s.x), '{}') into v_ids
    from (select e.article_fournisseur_id as x from public.v_carnets_hausses_ecarts e where e.article_fournisseur_id is not null and e.sens <> 'date_trop_ancienne'
             and exists (select 1 from public.articles_fournisseur a where a.id = e.article_fournisseur_id and a.espace_id = v_espace)   -- 146 : l'espace, explicitement
          union
          select c.article_fournisseur_id from public.carnets_hausses c
           where c.espace_id = v_espace and c.sorte = 'annuel' and c.archive_le is null
           group by c.article_fournisseur_id having max(c.date_depart) < v_janvier) s;
  foreach v_a in array v_ids[1:v_lot] loop
    v_t := v_t + 1;
    if public.refaire_carnets_article(v_a) = 'refait' then v_n := v_n + 1; end if;
  end loop;
  -- 161 : au dernier lot, les articles en négociation (une facture lue par un robot ne refait aucun carnet, et la vue de contrôle ne regarde que les carnets permanents).
  if cardinality(v_ids) <= v_lot then
    for v_a in select distinct d.article_fournisseur_id from public.negociations_references r join public.decisions_hausses d on d.id = r.decision_id and d.espace_id = r.espace_id
                where r.espace_id = v_espace and r.archive_le is null and d.archive_le is null and not (d.article_fournisseur_id = any (v_ids)) order by 1 loop
      v_t := v_t + 1;
      if public.refaire_carnets_article(v_a) = 'refait' then v_n := v_n + 1; end if;
    end loop;
  end if;
  return jsonb_build_object('traites', v_t, 'refaits', v_n, 'restants', greatest(cardinality(v_ids) - v_lot, 0));
end $$;

-- ------------------------------------------------------------------ 7. Les droits (refaits à CHAQUE passage : 007 redonne tout)
revoke all on function public.negociation_reglee(uuid),
  public.negociation_achats_article(uuid, uuid),
  public.decider_hausse(uuid, text, date, numeric, text, uuid),
  public.suggerer_negociation(uuid, uuid, date, numeric, text),
  public.regler_reference_negociation(uuid, uuid, date, numeric, text, text, uuid),
  public.refaire_carnets_article(uuid),
  public.carnets_refaire_factures(uuid[], boolean),
  public.carnets_apres_ajout(),
  public.carnets_apres_modification(),
  public.carnets_apres_lien(),
  public.carnets_apres_lien_modifie(),
  public.carnets_passage_du_jour(integer)
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.negociation_reglee(uuid),
  public.negociation_achats_article(uuid, uuid),
  public.decider_hausse(uuid, text, date, numeric, text, uuid),
  public.suggerer_negociation(uuid, uuid, date, numeric, text),
  public.regler_reference_negociation(uuid, uuid, date, numeric, text, text, uuid),
  public.refaire_carnets_article(uuid),
  public.carnets_refaire_factures(uuid[], boolean),
  public.carnets_apres_ajout(),
  public.carnets_apres_modification(),
  public.carnets_apres_lien(),
  public.carnets_apres_lien_modifie(),
  public.carnets_passage_du_jour(integer) to porte;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
