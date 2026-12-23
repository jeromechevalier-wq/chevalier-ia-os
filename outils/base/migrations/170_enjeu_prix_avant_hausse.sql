-- 170 : L'ENJEU PAR AN D'UNE HAUSSE PART DU PRIX D'AVANT LA HAUSSE, PLUS DU PRIX AU 1er JANVIER (décision du propriétaire, 23/12/2026).
-- PLAN : PAS ENCORE INSTALLÉE.
--
-- Le défaut : pour une hausse « à décider », l'enjeu par an venait du carnet de l'année (v_carnets_hausses.enjeu_an, 162), donc du prix en vigueur au 1er janvier. Une hausse d'octobre jamais
-- décidée tombait à 0 € (ou vide, sans achat dans l'année) le 1er janvier : le tri et le total ne disaient plus rien.
-- La règle : enjeu par an = (prix d'aujourd'hui − prix d'avant la hausse) × quantité achetée sur les 12 derniers mois. Le prix d'avant ne dépend plus de l'année civile.
--
-- Ce que fait ce fichier, et RIEN d'autre :
--   1. enjeu_hausse_article(article), NEUVE, lecture seule : le calcul ET tout ce qu'il faut pour l'expliquer (prix d'avant, sa date, sa facture, prix d'aujourd'hui, quantité, unité, enjeu).
--   2. v_enjeux_hausses, NEUVE : une ligne par article de fournisseur. À LIRE AVEC UN FILTRE sur article_fournisseur_id (le calcul relit les achats de chaque article demandé).
-- Le « prix d'avant » est celui de 132 (v_hausses_passage) : le prix du dernier jour d'achat dont le prix diffère du prix d'aujourd'hui, sur la période de l'espace, même tolérance d'un centime.
--   LA RÈGLE EST RECOPIÉE (comme dans 165) : si v_hausses_passage change, changer aussi cette fonction. Le test 170 compare les deux.
--   Deux précisions : (a) seuls les achats dans l'unité du dernier achat comptent (un prix au sac ne se compare pas à un prix à la palette) ; les prix sont ceux des factures, jamais ramenés à
--   l'unité d'un groupe ; (b) quand une négociation a donné un prix (« obtenu ») et que le fournisseur facture ENSUITE plus cher, le prix d'avant est le prix obtenu : c'est ce que montre la ligne.
-- Une hausse est RÉGLÉE quand la base dit qu'elle n'est plus à traiter (v_hausses_etat.a_traiter, 132) : acceptée, mise en négociation puis résultat noté, ou prix redescendu. Cette règle ne change pas.
-- NE CHANGENT PAS : l'enjeu d'une négociation (v_carnets_negociations, 162 : il part du prix de référence de la négociation) ; une négociation terminée reste figée (161) ; le coût des hausses
-- « depuis le 1er janvier » (137). v_carnets_hausses.enjeu_an d'un carnet de l'année reste dans la vue (on ne retire pas une colonne) mais plus aucun écran ne la lit.
--
-- MODIFIE DES DONNÉES EXISTANTES : NON. Aucune table, aucune colonne, aucun « security definer ».
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 132, 137 et 162. Indépendante de 166, 167 et 169. Rejouable ; après un rejeu de 007 (droits) : rejouer 170.
-- Retour arrière : scripts/170-revenir.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_hausses_passage') is null then
    raise exception '170 demande la migration 132 (hausse persistante)';
  end if;
  if to_regprocedure('public.carnets_achats_article(uuid)') is null then
    raise exception '170 demande la migration 137 (carnets du coût des hausses)';
  end if;
  if to_regprocedure('public.carnets_quantite_12_mois(jsonb, text)') is null or to_regprocedure('public.carnets_enjeu_an(numeric, numeric, numeric)') is null then
    raise exception '170 demande la migration 162 (enjeu par an)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le calcul, pour UN article
-- etat : « hausse » ; « pas_en_hausse » (enjeu 0) ; « sans_prix_avant » (aucun autre prix sur la période : enjeu vide) ; « sans_quantite » (aucun achat sur 12 mois : enjeu vide) ;
--        « sans_achat » (tout est vide). Une valeur inconnue est vide, jamais 0.
-- origine_avant : « achat » (facture_avant_* disent laquelle ; nb_factures_avant : combien de factures ce jour-là) ou « prix_obtenu » (une négociation : aucune facture).
create or replace function public.enjeu_hausse_article(p_article_fournisseur_id uuid)
returns table (etat text, unite_normalisee text, origine_avant text, prix_avant numeric, date_avant date, facture_avant_id uuid, facture_avant_numero text, nb_factures_avant integer,
               prix_actuel numeric, date_actuel date, quantite_12_mois numeric, enjeu_an numeric)
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_generic_plan as $$
declare v_achats jsonb := public.carnets_achats_article(p_article_fournisseur_id); v_debut date; v_coefficient numeric; v_obtenu numeric; v_obtenu_le date;
begin
  etat := 'sans_achat';
  v_debut := ((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date;
  -- L'unité du dernier achat (même ordre que les carnets : date, arrivée, facture, position).
  select a.unite, a.date_achat into unite_normalisee, date_actuel
    from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date, arrivee timestamptz, "position" integer, unite text)
   where a.date_achat >= v_debut
   order by a.date_achat desc, a.arrivee desc, a.facture_id desc, a."position" desc limit 1;
  if not found then return next; return; end if;

  -- Le coefficient ne sert qu'à la tolérance d'un centime, pour tomber sur le MÊME jour que v_hausses_passage (qui compare des prix ramenés à l'unité du groupe).
  select r.coefficient into v_coefficient from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id and r.valide_le is not null;
  if not found then
    select p.coefficient into v_coefficient from public.v_td_prix_ponts p where p.article_source_id = p_article_fournisseur_id and p.applique;
  end if;
  v_coefficient := case when v_coefficient > 0 then v_coefficient else 1 end;

  -- Recopié de v_hausses_passage (132) : le prix de chaque jour d'achat, puis le dernier jour dont le prix diffère du dernier.
  with jours as materialized (
    select a.date_achat as jour, sum(a.montant_ht) / sum(a.quantite) as prix, sum(a.quantite) as quantite
      from jsonb_to_recordset(v_achats) a(date_achat date, quantite numeric, montant_ht numeric, unite text)
     where a.date_achat >= v_debut and a.unite is not distinct from unite_normalisee
     group by a.date_achat
  ), dernier as (
    select j.prix, j.quantite from jours j where j.jour = date_actuel
  )
  select round(d.prix, 4), round(v.prix, 4), v.jour into prix_actuel, prix_avant, date_avant
    from dernier d
    left join lateral (select j.prix, j.jour from jours j where round(abs(j.prix - d.prix) * v_coefficient * least(j.quantite, d.quantite), 6) >= 0.01 order by j.jour desc limit 1) v on true;
  if prix_avant is not null then origine_avant := 'achat'; end if;

  -- Un prix obtenu par une négociation, puis une facture datée d'APRÈS : le prix d'avant est le prix obtenu (la même condition de date que v_hausses_etat).
  select r.prix_obtenu / case when d.article_reference_id is not null and d.coefficient_decision > 0 then d.coefficient_decision else 1 end, (r.saisi_le at time zone 'Europe/Paris')::date
    into v_obtenu, v_obtenu_le
    from public.decisions_hausses d
    join public.resultats_decisions r on r.decision_id = d.id and r.archive_le is null and r.resultat = 'obtenu'
   where d.article_fournisseur_id = p_article_fournisseur_id and d.archive_le is null and r.prix_obtenu > 0 limit 1;
  if v_obtenu is not null and date_actuel > v_obtenu_le then
    prix_avant := round(v_obtenu, 4); date_avant := v_obtenu_le; origine_avant := 'prix_obtenu';
  end if;

  if origine_avant = 'achat' then
    -- La facture d'avant : la plus récente du jour (arrivée, identifiant).
    select a.facture_id into facture_avant_id
      from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date, arrivee timestamptz, unite text)
     where a.date_achat = date_avant and a.unite is not distinct from unite_normalisee order by a.arrivee desc, a.facture_id desc limit 1;
    select count(distinct a.facture_id)::integer into nb_factures_avant
      from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date, unite text) where a.date_achat = date_avant and a.unite is not distinct from unite_normalisee;
    select nullif(btrim(f.numero), '') into facture_avant_numero from public.v_td_factures f where f.facture_id = facture_avant_id;
  end if;

  quantite_12_mois := public.carnets_quantite_12_mois(v_achats, unite_normalisee);
  enjeu_an := public.carnets_enjeu_an(quantite_12_mois, prix_avant, prix_actuel);   -- 162 : la MÊME formule que partout
  etat := case when prix_avant is null then 'sans_prix_avant' when quantite_12_mois is null then 'sans_quantite' when prix_actuel > prix_avant then 'hausse' else 'pas_en_hausse' end;
  return next;
end $$;
comment on function public.enjeu_hausse_article(uuid) is 'Lecture seule : l''enjeu par an d''une hausse = (prix d''aujourd''hui − prix d''avant la hausse) × quantité sur 12 mois, avec la facture d''avant et la quantité, pour l''expliquer. Ne dépend pas du 1er janvier. Inconnu : vide.';

-- ------------------------------------------------------------------ 2. La vue (à lire avec un filtre sur article_fournisseur_id)
create or replace view public.v_enjeux_hausses with (security_invoker = true) as
select a.id as article_fournisseur_id, a.fournisseur_id, e.etat, e.unite_normalisee, e.origine_avant, e.prix_avant, e.date_avant, e.facture_avant_id, e.facture_avant_numero, e.nb_factures_avant,
       e.prix_actuel, e.date_actuel, e.quantite_12_mois, e.enjeu_an
  from public.articles_fournisseur a
  cross join lateral public.enjeu_hausse_article(a.id) e;
comment on view public.v_enjeux_hausses is 'L''enjeu par an de chaque hausse, et de quoi l''expliquer (enjeu_hausse_article). À lire avec un filtre sur article_fournisseur_id.';

-- ------------------------------------------------------------------ 3. Les droits (refaits à CHAQUE passage : 007 redonne tout). La porte seule.
revoke all on public.v_enjeux_hausses from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_enjeux_hausses to porte;
revoke all on function public.enjeu_hausse_article(uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.enjeu_hausse_article(uuid) to porte;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
