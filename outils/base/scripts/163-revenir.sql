-- 163 : RETOUR ARRIÈRE (pas une migration ; joué par le test 163). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), avec l'accord du propriétaire. Rejouable. À jouer AVANT 162-revenir.sql, 161-revenir.sql, 156-revenir.sql et 137-revenir.sql.
-- Remet MOT POUR MOT suggerer_negociation et regler_reference_negociation (161) et ouvrir_negociation (156), puis retire les deux fonctions neuves. Aucune ligne écrite : les
-- négociations ouvertes restent, avec leurs chiffres. Les droits ne changent pas (« create or replace »).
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

create or replace function public.ouvrir_negociation(p_article_fournisseur_id uuid, p_date_prix_vu date, p_prix_vu numeric, p_ligne_id uuid, p_prix_facture_vu numeric,
                                                     p_facture_id uuid, p_date_reference date, p_prix_tape numeric, p_origine_tape text,
                                                     p_qui text, p_qui_id uuid default null) returns jsonb
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_obligatoire(); v_article uuid := p_article_fournisseur_id; v_facture uuid := p_facture_id; v_avant uuid; v_id uuid; v_deja boolean; v_r jsonb;
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Une négociation s''ouvre à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if not ((p_article_fournisseur_id is not null and p_date_prix_vu is not null and p_prix_vu is not null and p_ligne_id is null and p_prix_facture_vu is null)
          or (p_ligne_id is not null and p_prix_facture_vu is not null and p_article_fournisseur_id is null and p_date_prix_vu is null and p_prix_vu is null)) then
    raise exception 'Ouvrir une négociation : un article (avec la date et le prix vus) OU une ligne de facture (avec son prix vu)' using errcode = 'P0001', detail = 'demande_incoherente';
  end if;
  if p_ligne_id is not null then
    -- L'article de la ligne, pour prendre son verrou d'abord. Ligne inconnue ou pas au-dessus du prix : la fonction appelée le dit avec ses mots.
    select l.facture_id into v_facture from public.lignes_facture_lues l where l.id = p_ligne_id and l.espace_id = v_espace and l.archive_le is null;
    select x.article_fournisseur_id into v_article from public.v_lignes_prix_reference x where x.facture_id = v_facture and x.ligne_id = p_ligne_id;
    v_facture := coalesce(p_facture_id, v_facture);
  end if;
  if v_article is not null then
    perform pg_advisory_xact_lock(hashtextextended('hausse:' || v_espace || ':' || v_article::text, 0));
    select d.id into v_avant from public.decisions_hausses d
     where d.espace_id = v_espace and d.article_fournisseur_id = v_article and d.decision = 'a_negocier' and d.archive_le is null;
  end if;

  if p_ligne_id is not null then
    v_id := public.mettre_a_negocier_ligne(p_ligne_id, p_prix_facture_vu, p_qui, p_qui_id);
  else
    v_id := public.decider_hausse(p_article_fournisseur_id, 'a_negocier', p_date_prix_vu, p_prix_vu, p_qui, p_qui_id);
  end if;

  if exists (select 1 from public.resultats_decisions r where r.espace_id = v_espace and r.decision_id = v_id and r.archive_le is null) then
    raise exception 'Cette négociation a déjà un résultat, et le prix n''a pas changé depuis' using errcode = 'P0001', detail = 'negociation_terminee';
  end if;
  v_deja := v_id is not distinct from v_avant;
  if v_deja and exists (select 1 from public.negociations_references n where n.espace_id = v_espace and n.decision_id = v_id and n.archive_le is null) then
    select jsonb_build_object('carnet_id', v.carnet_id, 'date_reference', v.date_reference, 'facture_id', v.facture_id, 'facture_reliee_par', v.facture_reliee_par,
                              'prix_reference', v.prix_reference, 'origine_reference', v.origine_reference, 'total_euros', v.total_euros, 'etat', v.etat)
      into v_r from public.v_carnets_negociations v where v.decision_id = v_id;
  else
    v_r := public.regler_reference_negociation(v_id, v_facture, p_date_reference, p_prix_tape, p_origine_tape, p_qui, p_qui_id);
  end if;
  return jsonb_build_object('decision_id', v_id, 'deja_ouverte', v_deja) || coalesce(v_r, '{}'::jsonb);
end $$;

drop function if exists public.negociation_repere_propose(uuid, jsonb, uuid, date);
drop function if exists public.negociation_date_plancher(uuid, uuid);
