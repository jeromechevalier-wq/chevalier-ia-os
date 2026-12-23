-- 161 : RETOUR ARRIÈRE (pas une migration ; joué par le test 161). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), avec l'accord du propriétaire. Rejouable. À jouer AVANT 156-revenir.sql et 137-revenir.sql.
-- Remet MOT POUR MOT decider_hausse (060), suggerer_negociation (156), carnets_passage_du_jour (146) et sept fonctions de 137, puis retire les deux fonctions neuves. Aucune ligne écrite : les négociations
-- ouvertes restent, et leur avoir revient à l'ancien calcul au prochain changement de l'article (refaire_carnets_article). Les droits ne changent pas (« create or replace »).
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
  if v_trouve and v_d.decision = p_decision and not v_e.a_traiter then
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
  v_achats := public.carnets_achats_article(p_article_fournisseur_id);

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
    raise exception 'Cette facture n''est pas une facture acceptée qui porte cet article' using errcode = 'P0001', detail = 'facture_sans_cet_article';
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
  v_achats := public.carnets_achats_article(v_d.article_fournisseur_id);
  if p_facture_id is not null then
    select a.date_achat into v_date_facture from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date) where a.facture_id = p_facture_id limit 1;
    if not found then
      raise exception 'Cette facture n''est pas une facture acceptée qui porte cet article' using errcode = 'P0001', detail = 'facture_sans_cet_article';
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

  perform public.refaire_carnets_article(v_d.article_fournisseur_id);
  select c.* into v_c from public.carnets_hausses c where c.espace_id = v_espace and c.sorte = 'negociation' and c.decision_id = p_decision_id and c.archive_le is null;
  return jsonb_build_object('carnet_id', v_c.id, 'date_reference', v_date, 'facture_id', v_facture, 'facture_reliee_par', v_par, 'prix_reference', v_c.prix_reference,
                            'origine_reference', v_c.origine_reference, 'total_euros', v_c.total_euros, 'etat', v_c.etat);
end $$;

create or replace function public.refaire_carnets_article(p_article_fournisseur_id uuid) returns text
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_courant();
  v_achats jsonb; v_calc jsonb; v_change boolean := false; r record; e record;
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
      v_calc := public.carnets_calculer(v_achats, r.sorte, r.date_depart, r.date_arret, r.prix_tape, r.origine_tape, r.facture_id);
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

create or replace function public.carnets_refaire_factures(p_factures uuid[], p_decision boolean) returns void
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_f uuid; v_a uuid; v_acceptee boolean; v_articles uuid[] := '{}'; v_x uuid[];
begin
  for v_f in select distinct f from unnest(p_factures) f where f is not null order by 1 loop
    v_acceptee := public.statut_de_facture(v_f) = 'acceptee';
    if not v_acceptee and not p_decision then continue; end if;   -- sortie rapide
    select coalesce(array_agg(distinct s.a), '{}') into v_x
      from (select la.article_fournisseur_id as a
              from public.lignes_facture_lues ll
              join public.lignes_facture_articles la on la.ligne_id = ll.id and la.espace_id = ll.espace_id and la.archive_le is null
             where v_acceptee and ll.facture_id = v_f and ll.archive_le is null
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
  v_ids := array(select distinct n.facture_id from nouvelles n where n.facture_id is not null and public.statut_de_facture(n.facture_id) = 'acceptee');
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
                  where x.f is not null and public.statut_de_facture(x.f) = 'acceptee');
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
              where public.statut_de_facture(ll.facture_id) = 'acceptee' order by 1 loop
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
              where public.statut_de_facture(ll.facture_id) = 'acceptee' order by 1 loop
    perform public.refaire_carnets_article(v_a);
  end loop;
  return null;
end $$;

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
  return jsonb_build_object('traites', v_t, 'refaits', v_n, 'restants', greatest(cardinality(v_ids) - v_lot, 0));
end $$;

drop function if exists public.negociation_achats_article(uuid, uuid);
drop function if exists public.negociation_reglee(uuid);
