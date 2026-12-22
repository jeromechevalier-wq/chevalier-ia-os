-- 156 : OUVRIR UNE NÉGOCIATION, LA PORTE (machine à calculer les hausses, PR 2a : deux fonctions, rien d'autre).
-- PLAN : PAS ENCORE INSTALLÉE.
-- APRÈS UN REJEU DE 007 (qui redonne les fonctions à tous les rôles) : REJOUER 156 (et 137 avant elle).
--
-- Ce que fait ce fichier :
--   1. suggerer_negociation(…) : LECTURE SEULE. Pour un article de fournisseur, la facture, la date, le prix de référence et le coût des hausses que l'on proposera à la
--      personne avant d'ouvrir une négociation. N'écrit rien, ne calcule rien elle-même : règle T5 (carnets_suggestion_negociation) et calcul d'un carnet
--      (carnets_calculer), tous deux de 137. Le coût proposé est donc exactement celui du carnet que l'on obtiendra en ouvrant avec les mêmes valeurs.
--   2. ouvrir_negociation(…) : UNE transaction, UNE porte, deux formes (un article, ou une ligne de facture). Elle APPELLE decider_hausse (060) ou
--      mettre_a_negocier_ligne (052), puis regler_reference_negociation (137). Aucune de leurs règles n'est recopiée ici (leurs corps peuvent changer sans toucher à 156).
--      Un refus du réglage annule tout : rien n'est ouvert, l'ancienne décision n'est pas archivée.
--   3. Les droits : « exécuter » au seul rôle porte.
-- Exemple à 100 € : achats à 100 €, puis 104 € le 12/06, puis 104 € le 18/09 (facture choisie) : prix proposé 100 €, date proposée 12/06.
--
-- MODIFIE DES DONNÉES EXISTANTES : NON. Aucune table, aucune colonne, aucune vue ; aucune fonction existante redéfinie ; aucun « security definer ».
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 052, 060, 132, 137. Rejouable.
-- Retour arrière : scripts/156-revenir.sql (retire les deux fonctions, rien d'autre).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.mettre_a_negocier_ligne(uuid, numeric, text, uuid)') is null then raise exception '156 demande la migration 052 (à négocier depuis une facture)'; end if;
  if to_regprocedure('public.decider_hausse(uuid, text, date, numeric, text, uuid)') is null then raise exception '156 demande la migration 060 (decider_hausse)'; end if;
  if to_regclass('public.v_hausses_passage') is null then raise exception '156 demande la migration 132 (le jour où le prix a changé)'; end if;
  if to_regprocedure('public.regler_reference_negociation(uuid, uuid, date, numeric, text, text, uuid)') is null
     or to_regprocedure('public.carnets_calculer(jsonb, text, date, date, numeric, text, uuid)') is null
     or to_regprocedure('public.carnets_suggestion_negociation(jsonb, uuid)') is null
     or to_regprocedure('public.carnets_achats_article(uuid)') is null
     or to_regclass('public.v_carnets_negociations') is null then
    raise exception '156 demande la migration 137 (carnets du coût des hausses)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La proposition (n'écrit rien)
-- suggerer_negociation(article, facture, date, prix tapé, origine du prix tapé).
--   FACTURE DONNÉE : acceptée, de cet espace, portant l'article (facture_sans_cet_article) ; la proposition se fait sur ELLE, même si l'article n'est pas « en hausse ».
--     Date donnée après cette facture : date_facture_differente. Sans date : la date de la règle T5.
--   DATE SEULE : la première facture de l'article à partir de cette date (facture_reliee_par = date) ; aucune : aucun_achat_depuis.
--   NI FACTURE NI DATE : article en hausse : la plus récente (arrivée, identifiant) des factures du jour où le prix est passé au prix d'aujourd'hui (v_hausses_passage) ;
--     sinon cas = aucune_hausse et tout le reste vide (v_hausses_passage.date_passage est aussi rempli après une BAISSE : c'est v_hausses_etat.en_hausse qui décide).
--   PRIX : celui du carnet que l'on obtiendra (carnets_calculer) : il suit la date, sauf s'il est tapé. Sans achat avant la date et sans prix tapé : vide (etat = sans_prix).
-- Rend { cas (proposition | aucune_hausse), facture_id, facture_reliee_par (personne | date | vide tant que la personne n'a pas confirmé la facture proposée),
--        date_reference, prix_reference, origine_reference, reference_date, unite, total_euros, etat, nb_achats, nb_hors_unite }. Inconnu = vide, jamais 0.
-- Refus, dans l'ordre : prix_invalide, origine_invalide, article_introuvable, facture_sans_cet_article, date_facture_differente, aucun_achat_depuis (mots de 137).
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
comment on function public.suggerer_negociation(uuid, uuid, date, numeric, text) is 'Lecture seule : la facture, la date et le prix de référence proposés avant d''ouvrir une négociation, avec le coût des hausses du carnet que l''on obtiendrait.';

-- ------------------------------------------------------------------ 2. Ouvrir (une seule transaction)
-- ouvrir_negociation(…) : exactement UNE des deux formes (demande_incoherente sinon) :
--   (A) l'article, avec la date et le prix du dernier achat VUS : decider_hausse(…, 'a_negocier', …) ;
--   (B) la ligne de facture, avec le prix facturé VU : mettre_a_negocier_ligne(…) ; la facture confirmée est celle de la ligne si aucune autre n'est donnée.
-- En plus, facultatifs : la facture confirmée, la date de référence, le prix tapé et son origine (tape, prix_convenu) : règles et refus de regler_reference_negociation.
-- Ordre : voie permise ; verrou « hausse:<espace>:<article> » (le même que 060 et 052, repris sans attendre par elles) ; la négociation en cours est lue ; la fonction
-- existante est appelée (ses refus remontent tels quels : prix_change, pas_de_depassement…) ; puis :
--   - la décision rendue a déjà un résultat (prix inchangé depuis) : refus negociation_terminee ;
--   - elle est déjà ouverte ET réglée : rien n'est écrit, deja_ouverte = vrai avec les chiffres EN VIGUEUR (la date et le prix se changent par « régler la référence ») ;
--   - déjà ouverte sans réglage (avant la machine) : le geste de la personne crée son carnet, deja_ouverte = vrai ;
--   - neuve : réglée, deja_ouverte = faux.
-- Rend { decision_id, deja_ouverte } plus tout ce que rend regler_reference_negociation.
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
comment on function public.ouvrir_negociation(uuid, date, numeric, uuid, numeric, uuid, date, numeric, text, text, uuid) is 'Ouvre une négociation depuis un article ou depuis une ligne de facture, et règle sa date et son prix de référence, en une seule transaction : un refus n''ouvre rien.';

-- ------------------------------------------------------------------ 3. Les droits (refaits à CHAQUE passage : 007 redonne tout à porte, n8n et indicateurs)
revoke all on function public.suggerer_negociation(uuid, uuid, date, numeric, text),
  public.ouvrir_negociation(uuid, date, numeric, uuid, numeric, uuid, date, numeric, text, text, uuid)
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.suggerer_negociation(uuid, uuid, date, numeric, text),
  public.ouvrir_negociation(uuid, date, numeric, uuid, numeric, uuid, date, numeric, text, text, uuid) to porte;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
