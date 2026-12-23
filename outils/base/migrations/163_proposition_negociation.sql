-- 163 : LA PROPOSITION COMPLÈTE, LA NOUVELLE NÉGOCIATION PAR LA MÊME FACTURE, ET LA DATE PLANCHER (machine à calculer les hausses, partie 3a, 23/12/2026).
-- PLAN : PAS ENCORE INSTALLÉE.
--
-- Ce que fait ce fichier :
--   1. suggerer_negociation rend aussi ce que la fenêtre « Ouvrir la négociation » affiche : facture_numero, facture_date, facture_prix, quantite_12_mois, enjeu_an, date_plancher.
--      Les six clés sont TOUJOURS là (vides si inconnu, jamais 0), même pour « aucune_hausse » : la clé facture_numero dit à l'écran que la base est à jour.
--      L'enjeu par an est celui de 162 (carnets_quantite_12_mois, carnets_enjeu_an), sur les achats de negociation_achats_article (161). Aucun calcul recopié.
--      Exemple à 100 € : prix de référence 100 €, dernier prix 104 €, 160 unités sur 12 mois : (104 − 100) × 160 = 640 €.
--      facture_prix est dans l'unité du calcul (clé « unite ») ; facture sans ligne dans cette unité : vide. Sans prix avant la date (sans_prix) : l'unité de la facture.
--   2. Par une LIGNE de facture, quand cette facture avait ouvert une négociation TERMINÉE : ouvrir_negociation crée une nouvelle négociation par decider_hausse (161). L'ancienne
--      passe à l'historique avec son résultat, son réglage et son carnet. negociation_terminee reste en filet de sécurité ; plus aucun des deux chemins ne l'atteint.
--   3. LE PLANCHER : ne jamais redemander tout seul un avoir déjà demandé. Le carnet d'une négociation terminée compte jusqu'à sa date d'arrêt, ce jour compris ; la nouvelle part
--      donc par défaut du LENDEMAIN de la plus grande date d'arrêt de l'article (negociation_date_plancher ; négociations archivées comprises).
--        Sans facture : date de la règle T5 avant le plancher : la date devient le plancher, avec la première facture à partir de lui ; aucune : aucune_hausse (proposer),
--          aucun_achat_depuis (régler et ouvrir).
--        Facture donnée, du plancher ou après : la plus tardive des deux dates. Facture donnée AVANT le plancher : la date de cette facture (la personne l'a choisie elle-même).
--        Date donnée par la personne : toujours respectée, même avant le plancher.
--      suggerer_negociation et regler_reference_negociation lisent la MÊME fonction (negociation_repere_propose). Article sans négociation terminée : rien ne change.
--
-- CORPS : suggerer_negociation et regler_reference_negociation partent de 161, ouvrir_negociation de 156 ; seules les lignes « 163 » sont neuves.
-- LIMITES : (a) la nouvelle négociation du point 2 n'a pas de « facture d'origine » (colonne de 052, écrite seulement par mettre_a_negocier_ligne) : sa facture est celle de son
-- réglage ; (b) elle demande, comme par l'article, un achat compté sur la période (aucun_achat, 060). Les deux se règlent dans mettre_a_negocier_ligne, quand 155 (qui la réécrit) sera là.
--
-- MODIFIE DES DONNÉES EXISTANTES : NON. Aucune table, colonne ni vue ; aucun « security definer ».
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 156, 161 et 162. Marche avec ou sans 155. Rejouable.
-- PIÈGE DU REJEU : après un rejeu de 137, 156, 161 ou 007 (droits) : REJOUER 163.
-- Retour arrière : scripts/163-revenir.sql, à jouer AVANT ceux de 162, 161, 156 et 137.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.ouvrir_negociation(uuid, date, numeric, uuid, numeric, uuid, date, numeric, text, text, uuid)') is null then
    raise exception '163 demande la migration 156 (ouvrir une négociation)';
  end if;
  if to_regprocedure('public.negociation_achats_article(uuid, uuid)') is null
     or position('161' in (select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.decider_hausse(uuid, text, date, numeric, text, uuid)'))) = 0 then
    raise exception '163 demande la migration 161 (négocier toute facture non rejetée)';
  end if;
  if to_regprocedure('public.carnets_quantite_12_mois(jsonb, text)') is null or to_regprocedure('public.carnets_enjeu_an(numeric, numeric, numeric)') is null then
    raise exception '163 demande la migration 162 (enjeu par an)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le plancher et le repère proposé (lecture seule)
-- p_sauf_decision_id : la négociation que l'on règle ; son propre carnet, même arrêté, ne repousse jamais sa date.
create or replace function public.negociation_date_plancher(p_article_fournisseur_id uuid, p_sauf_decision_id uuid default null) returns date
language sql stable
set search_path = public, pg_temp as $$
  select max(c.date_arret) + 1 from public.carnets_hausses c
   where c.espace_id = public.espace_courant() and c.article_fournisseur_id = p_article_fournisseur_id and c.sorte = 'negociation' and c.date_arret is not null
     and c.decision_id is distinct from p_sauf_decision_id
$$;
comment on function public.negociation_date_plancher(uuid, uuid) is 'Lecture seule : le lendemain de la dernière négociation terminée de l''article (archivées comprises) : la nouvelle ne part pas plus tôt toute seule. Aucune : vide.';

-- La facture et la date proposées quand la personne n'a PAS donné de date : règle T5 (carnets_suggestion_negociation, 137), puis le plancher. Sans facture donnée : la plus récente
-- des factures du jour où le prix est passé au prix d'aujourd'hui (156). Rien à proposer : vide.
create or replace function public.negociation_repere_propose(p_article_fournisseur_id uuid, p_achats jsonb, p_facture_id uuid, p_plancher date) returns jsonb
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_facture uuid := p_facture_id; v_date_facture date; v_date date;
begin
  if v_facture is null then
    select a.facture_id into v_facture
      from public.v_hausses_passage p
      join public.v_hausses_etat e on e.article_fournisseur_id = p.article_fournisseur_id and e.en_hausse
      join lateral jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date, arrivee timestamptz) on a.date_achat = p.date_passage
     where p.article_fournisseur_id = p_article_fournisseur_id
     order by a.arrivee desc, a.facture_id desc limit 1;
    if not found then return null; end if;
  end if;
  select a.date_achat into v_date_facture from jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date) where a.facture_id = v_facture limit 1;
  if not found then return null; end if;
  v_date := coalesce((public.carnets_suggestion_negociation(p_achats, v_facture) ->> 'date_reference')::date, v_date_facture);   -- règle T5
  if v_date < p_plancher then
    if p_facture_id is not null then
      v_date := least(v_date_facture, p_plancher);   -- facture choisie avant le plancher : sa date ; du plancher ou après : le plancher
    else
      v_date := p_plancher;
      select a.facture_id into v_facture from jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date, arrivee timestamptz)
       where a.date_achat >= p_plancher order by a.date_achat, a.arrivee, a.facture_id limit 1;
      if not found then return null; end if;
    end if;
  end if;
  return jsonb_build_object('facture_id', v_facture, 'date_reference', v_date);
end $$;
comment on function public.negociation_repere_propose(uuid, jsonb, uuid, date) is 'Lecture seule : la facture et la date de référence proposées quand la personne ne donne pas de date (règle T5, jamais avant le plancher). Rien à proposer : vide.';

-- ------------------------------------------------------------------ 2. Proposer (161)
create or replace function public.suggerer_negociation(p_article_fournisseur_id uuid, p_facture_id uuid default null, p_date_reference date default null,
                                                       p_prix_tape numeric default null, p_origine_tape text default null) returns jsonb
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_obligatoire(); v_achats jsonb; v_facture uuid; v_date_facture date; v_date date; v_par text; v_origine text; v_e jsonb;
  v_plancher date; v_p jsonb; v_unite text; v_numero text; v_q numeric;   -- 163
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
  v_plancher := public.negociation_date_plancher(p_article_fournisseur_id);   -- 163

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
    v_p := public.negociation_repere_propose(p_article_fournisseur_id, v_achats, null, v_plancher);   -- 163
    if v_p is null then   -- 163
      return jsonb_build_object('cas', 'aucune_hausse', 'facture_id', null, 'facture_reliee_par', null, 'date_reference', null, 'prix_reference', null, 'origine_reference', null,
                                'reference_date', null, 'unite', null, 'total_euros', null, 'etat', null, 'nb_achats', null, 'nb_hors_unite', null,
                                'facture_numero', null, 'facture_date', null, 'facture_prix', null, 'quantite_12_mois', null, 'enjeu_an', null, 'date_plancher', v_plancher);   -- 163
    end if;
    v_facture := (v_p ->> 'facture_id')::uuid;   -- 163
  end if;

  select a.date_achat into v_date_facture from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date) where a.facture_id = v_facture limit 1;
  if not found then
    raise exception 'Cette facture ne peut pas servir à négocier cet article' using errcode = 'P0001', detail = 'facture_sans_cet_article';
  end if;
  if p_date_reference > v_date_facture then
    raise exception 'La date de référence est après la facture confirmée (%)', v_date_facture using errcode = 'P0001', detail = 'date_facture_differente';
  end if;
  -- 163 : la date donnée est toujours respectée ; sinon la règle T5 et le plancher (une seule fonction).
  v_date := coalesce(p_date_reference, (coalesce(v_p, public.negociation_repere_propose(p_article_fournisseur_id, v_achats, v_facture, v_plancher)) ->> 'date_reference')::date);   -- 163
  v_e := public.carnets_calculer(v_achats, 'negociation', v_date, null, p_prix_tape, v_origine, v_facture) -> 'entete';
  -- 163 : ce que la fenêtre affiche, dans l'unité du calcul. Sans prix avant la date, le calcul n'a pas d'unité : celle de la facture.
  v_unite := v_e ->> 'unite_normalisee';   -- 163
  if v_e ->> 'etat' = 'sans_prix' then   -- 163
    select a.unite into v_unite from jsonb_to_recordset(v_achats) a(facture_id uuid, "position" integer, unite text) where a.facture_id = v_facture order by a."position" limit 1;   -- 163
  end if;   -- 163
  select nullif(btrim(f.numero), '') into v_numero from public.v_td_factures f where f.facture_id = v_facture;   -- 163
  if v_e ->> 'prix_reference' is not null then v_q := public.carnets_quantite_12_mois(v_achats, v_unite); end if;   -- 163 : vide sans prix de référence, comme les vues de 162
  return jsonb_build_object('cas', 'proposition', 'facture_id', v_facture, 'facture_reliee_par', v_par, 'date_reference', v_date,
                            'prix_reference', v_e -> 'prix_reference', 'origine_reference', v_e -> 'origine_reference', 'reference_date', v_e -> 'reference_date',
                            'unite', v_unite, 'total_euros', v_e -> 'total_euros', 'etat', v_e -> 'etat',
                            'nb_achats', v_e -> 'nb_achats', 'nb_hors_unite', v_e -> 'nb_hors_unite',
                            'facture_numero', v_numero, 'facture_date', v_date_facture, 'facture_prix', round(public.carnets_prix_facture(v_achats, v_facture, v_unite), 4),   -- 163
                            'quantite_12_mois', v_q, 'enjeu_an', public.carnets_enjeu_an(v_q, (v_e ->> 'prix_reference')::numeric, (v_e ->> 'dernier_prix')::numeric),   -- 163
                            'date_plancher', v_plancher);   -- 163
end $$;

-- ------------------------------------------------------------------ 3. Régler (161)
create or replace function public.regler_reference_negociation(p_decision_id uuid, p_facture_id uuid, p_date_reference date, p_prix_tape numeric,
                                                               p_origine_tape text, p_qui text, p_qui_id uuid default null) returns jsonb
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_obligatoire(); v_d public.decisions_hausses%rowtype; v_achats jsonb; v_date date; v_facture uuid; v_par text;
  v_date_facture date; v_origine text; v_avant public.negociations_references%rowtype; v_trouve boolean; v_id uuid; v_c public.carnets_hausses%rowtype;
  v_plancher date; v_p jsonb;   -- 163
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
  v_plancher := public.negociation_date_plancher(v_d.article_fournisseur_id, p_decision_id);   -- 163 : jamais le carnet de cette négociation elle-même
  if p_facture_id is not null then
    select a.date_achat into v_date_facture from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date) where a.facture_id = p_facture_id limit 1;
    if not found then
      raise exception 'Cette facture ne peut pas servir à négocier cet article' using errcode = 'P0001', detail = 'facture_sans_cet_article';
    end if;
    if p_date_reference is not null and p_date_reference > v_date_facture then
      raise exception 'La date de référence est après la facture confirmée (%)', v_date_facture using errcode = 'P0001', detail = 'date_facture_differente';
    end if;
    -- 163 : sans date donnée, la règle T5 et le plancher (la même fonction que la proposition).
    v_date := coalesce(p_date_reference, (public.negociation_repere_propose(v_d.article_fournisseur_id, v_achats, p_facture_id, v_plancher) ->> 'date_reference')::date);   -- 163
    v_facture := p_facture_id;
    v_par := 'personne';
  else
    -- 163 : ni facture ni date, après une négociation terminée : la proposition ; aucun achat depuis le plancher : aucun_achat_depuis. Sans plancher : date_obligatoire, comme avant.
    v_date := p_date_reference;   -- 163
    if p_date_reference is null and v_plancher is not null then   -- 163
      v_p := public.negociation_repere_propose(v_d.article_fournisseur_id, v_achats, null, v_plancher);   -- 163
      v_date := (v_p ->> 'date_reference')::date;   -- 163
      if v_p is null and not exists (select 1 from jsonb_to_recordset(v_achats) a(date_achat date) where a.date_achat >= v_plancher) then v_date := v_plancher; end if;   -- 163
    end if;   -- 163
    if v_date is null then   -- 163
      raise exception 'Une date de référence ou une facture est obligatoire' using errcode = 'P0001', detail = 'date_obligatoire';
    end if;
    if v_p is not null then   -- 163
      v_facture := (v_p ->> 'facture_id')::uuid;   -- 163 : la facture de la proposition
    else   -- 163
      select a.facture_id into v_facture from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date, arrivee timestamptz)
       where a.date_achat >= v_date order by a.date_achat, a.arrivee, a.facture_id limit 1;
      if not found then
        raise exception 'Aucun achat de cet article depuis le %', to_char(v_date, 'DD/MM/YY') using errcode = 'P0001', detail = 'aucun_achat_depuis';
      end if;
    end if;   -- 163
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

-- ------------------------------------------------------------------ 4. Ouvrir (156)
create or replace function public.ouvrir_negociation(p_article_fournisseur_id uuid, p_date_prix_vu date, p_prix_vu numeric, p_ligne_id uuid, p_prix_facture_vu numeric,
                                                     p_facture_id uuid, p_date_reference date, p_prix_tape numeric, p_origine_tape text,
                                                     p_qui text, p_qui_id uuid default null) returns jsonb
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_obligatoire(); v_article uuid := p_article_fournisseur_id; v_facture uuid := p_facture_id; v_avant uuid; v_id uuid; v_deja boolean; v_r jsonb;
  v_vu_date date; v_vu_prix numeric;   -- 163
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
    -- 163 : la facture est celle qui avait ouvert une négociation TERMINÉE : mettre_a_negocier_ligne rend encore l'ancienne. Une NOUVELLE est créée par decider_hausse (161), qui
    -- range l'ancienne à l'historique : la règle n'est écrite qu'une fois. Le prix de la ligne vient d'être contrôlé ; le dernier prix de l'article est lu ici, sous le verrou.
    if exists (select 1 from public.resultats_decisions r where r.espace_id = v_espace and r.decision_id = v_id and r.archive_le is null) then   -- 163
      select d.article_fournisseur_id into v_article from public.decisions_hausses d where d.espace_id = v_espace and d.id = v_id;   -- 163
      select e.date_dernier, e.prix_dernier into v_vu_date, v_vu_prix from public.v_hausses_etat e where e.article_fournisseur_id = v_article;   -- 163
      v_id := public.decider_hausse(v_article, 'a_negocier', v_vu_date, v_vu_prix, p_qui, p_qui_id);   -- 163
    end if;   -- 163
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

-- ------------------------------------------------------------------ 5. Les droits (refaits à CHAQUE passage : 007 redonne tout)
revoke all on function public.negociation_date_plancher(uuid, uuid),
  public.negociation_repere_propose(uuid, jsonb, uuid, date),
  public.suggerer_negociation(uuid, uuid, date, numeric, text),
  public.regler_reference_negociation(uuid, uuid, date, numeric, text, text, uuid),
  public.ouvrir_negociation(uuid, date, numeric, uuid, numeric, uuid, date, numeric, text, text, uuid)
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.negociation_date_plancher(uuid, uuid),
  public.negociation_repere_propose(uuid, jsonb, uuid, date),
  public.suggerer_negociation(uuid, uuid, date, numeric, text),
  public.regler_reference_negociation(uuid, uuid, date, numeric, text, text, uuid),
  public.ouvrir_negociation(uuid, date, numeric, uuid, numeric, uuid, date, numeric, text, text, uuid) to porte;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
