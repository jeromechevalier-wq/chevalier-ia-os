-- 035 : « Poids € » des articles (Pareto en euros sur 12 mois) et « Sans équivalent » (Achats, Articles, PR A75 du 30/11/2026).
--
-- Partie 1, « Poids € » : où vont les euros des achats. Calculé UNE fois, dans la base, pour l'écran, l'assistant et n8n.
--   - classe_poids(p_cumul_avant) : fonction PURE et générique (le mot « Poids € » servira à d'autres tables). Elle range un élément d'après la part
--     cumulée des éléments PLUS gros que lui : 'A' sous 80 %, 'B' sous 95 %, sinon 'C'. Même convention que v_td_pareto_fournisseurs (006, dans_80_pct) :
--     l'élément qui FAIT passer le cumul au-dessus de 80 % est encore A.
--   - v_td_articles_poids (security_invoker) : une ligne par article de fournisseur (tous, même sans achat) : achete_ht_12_mois (somme des montants HT
--     des lignes qui comptent, sur les 12 derniers mois, heure de Paris), nb_factures_12_mois (factures distinctes, integer), poids ('A', 'B' ou 'C').
--     Les lignes qui comptent sont celles de v_td_prix_lignes (006) : facture acceptée, type « facture » (pas un avoir), date non future, quantité > 0,
--     montant > 0 ; on ne recopie pas sa règle. Chaque ligne de facture compte UNE fois (distinct sur ligne_id). Un article à 0 € est toujours C ;
--     total à 0 € : tout le monde est C (pas de division par zéro). Ordre stable : montant décroissant, puis identifiant de l'article.
--
-- Partie 2, « Sans équivalent » : marquer_sans_equivalent(p_article_fournisseur_id, p_qui, p_qui_id) rend l'identifiant de l'article interne.
--   La seule voie qui crée EXPRÈS un rapprochement validé à un seul article (un article qui n'a pas d'équivalent chez un autre fournisseur garde son prix).
--   Les autres règles « au moins 2 articles » ne bougent pas (écran, IA, 029, 031).
--   1. « qui » obligatoire (qui_obligatoire) ; l'espace ; l'article existe dans l'espace (article_introuvable : la sécurité par ligne rend invisible
--      un article d'un autre espace).
--   2. L'article doit être LIBRE : validé → deja_rapproche ; suggestion de l'IA dont la référence a au moins un autre rapprochement en cours (une
--      suggestion que l'écran montre) → deja_rapproche (décision du 30/11 : on valide ou on refuse d'abord la suggestion). Une suggestion restée SEULE
--      sur sa référence (l'écran la montre « À rapprocher ») passe : valider_rapprochement la remplace (la ligne « validation » garde l'« avant ») et
--      l'ancienne référence orpheline se désactive.
--   3. L'article interne : nom = la désignation (espaces rangés, 120 caractères au plus), unité = celle de l'article (vide, ou inconnue de la liste
--      fermée des unités (009) : 'u'). Nom déjà pris par un article interne LIBRE de même unité : on le reprend (réactivé par le déclencheur de 005 / 009).
--      Pris par un article interne occupé, ou d'une autre unité : « désignation (fournisseur) », puis « … (2) » à « … (20) » (on coupe la désignation,
--      jamais le suffixe) ; rien de libre : nom_deja_pris. Le nom passe TOUJOURS par creer_article_reference (005 : verrou du nom, ligne « creation »).
--   4. Verrous dans l'ordre de 029, 030, 031 : les lignes des références d'abord (ordre des identifiants), puis les rapprochements en cours. Relu sous
--      verrou : l'article n'est plus dans l'état lu → deja_rapproche ; la référence a reçu un autre article, ou son unité n'est plus la même →
--      groupe_a_relire. Rien n'est écrit (la création éventuelle de l'article interne est annulée avec la transaction).
--   5. L'écriture : valider_rapprochement(article, référence, 1, qui) de 031 (mêmes verrous, journal « validation »). Aucune valeur nouvelle dans les
--      listes fermées du journal (009).
--   Droits : rôle porte seulement (une personne agit, par /action/marquer_sans_equivalent) ; jamais robot_reflets ni indicateurs.
--
-- Limite connue (elle existe déjà dans 031, on ne la corrige pas ici) : deux validations vraiment simultanées du MÊME article libre vers deux
-- références différentes ne se voient pas (il n'y a pas de ligne à verrouiller tant que l'article n'a pas de rapprochement) ; la seconde remplace la première.
-- Aucune table, colonne ni ligne d'un espace touchée par ce fichier ; les vues ne vont pas au registre (il ne cite que des tables).
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction, APRÈS 031. Rejouable (create or replace).
-- Tout rejeu des migrations va jusqu'à la DERNIÈRE.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.creer_article_reference(text, text, text, uuid)') is null
     or to_regprocedure('public.desactiver_reference_orpheline(uuid, text, uuid)') is null
     or to_regprocedure('public.valider_rapprochement(uuid, uuid, numeric, text, uuid)') is null then
    raise exception '035 demande 005, 029, 030 et 031 (migration 005 absente)';
  end if;
  if to_regprocedure('public.defaire_groupe(uuid, uuid[], text, uuid)') is null then
    raise exception '035 demande 005, 029, 030 et 031 (migration 029 absente)';
  end if;
  if to_regprocedure('public.annuler_refus_suggestion(uuid, uuid, numeric, text, uuid)') is null then
    raise exception '035 demande 005, 029, 030 et 031 (migration 030 absente)';
  end if;
  -- 031 : valider_rapprochement relit sous verrou (groupe_a_relire) et refuse de casser un groupe (groupe_un_seul_article).
  if position('groupe_un_seul_article' in (select p.prosrc from pg_proc p where p.oid = 'public.valider_rapprochement(uuid, uuid, numeric, text, uuid)'::regprocedure)) = 0 then
    raise exception '035 demande 005, 029, 030 et 031 (migration 031 absente)';
  end if;
  if to_regclass('public.v_td_prix_lignes') is null then
    raise exception '035 demande la vue v_td_prix_lignes (migration 006)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. « Poids € »
create or replace function public.classe_poids(p_cumul_avant numeric) returns text
language sql immutable parallel safe as $$
  select case when p_cumul_avant < 0.8 - 0.0000001 then 'A'
              when p_cumul_avant < 0.95 - 0.0000001 then 'B'
              else 'C' end
$$;

create or replace view public.v_td_articles_poids with (security_invoker = true) as
with lignes as (
  -- Chaque ligne de facture UNE fois (v_td_prix_lignes a des jointures), sur les 12 derniers mois (heure de Paris).
  select distinct on (l.ligne_id) l.ligne_id, l.article_fournisseur_id, l.facture_id, l.montant_ht
    from public.v_td_prix_lignes l
   where l.article_fournisseur_id is not null
     and l.date_prix >= (((now() at time zone 'Europe/Paris')::date - interval '12 months')::date)
   order by l.ligne_id
), par_article as (
  select a.id as article_fournisseur_id,
         coalesce(sum(x.montant_ht), 0)::numeric as achete,
         count(distinct x.facture_id)::integer as nb_factures
    from public.articles_fournisseur a
    left join lignes x on x.article_fournisseur_id = a.id
   group by a.id
), rangs as (
  select p.article_fournisseur_id, p.achete, p.nb_factures,
         sum(p.achete) over () as total,
         sum(p.achete) over (order by p.achete desc, p.article_fournisseur_id rows between unbounded preceding and current row) as cumul
    from par_article p
)
select r.article_fournisseur_id,
       r.achete as achete_ht_12_mois,
       r.nb_factures as nb_factures_12_mois,
       case when r.achete <= 0 or r.total <= 0 then 'C'
            else public.classe_poids(coalesce(lag(r.cumul / nullif(r.total, 0)) over (order by r.achete desc, r.article_fournisseur_id), 0))
       end as poids
  from rangs r;

-- ------------------------------------------------------------------ 2. « Sans équivalent »
create or replace function public.marquer_sans_equivalent(p_article_fournisseur_id uuid, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare
  v_designation text; v_unite_lue text; v_fournisseur text; v_unite text;
  v_r public.rapprochements_articles%rowtype; v_trouve boolean; v_ancienne uuid;
  v_s public.rapprochements_articles%rowtype; v_trouve_s boolean;
  v_base text; v_suffixe text; v_nom text; v_choisi text; v_i integer; v_cand_id uuid; v_cand_unite text; v_ref uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Sans équivalent : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform public.espace_obligatoire();
  -- 1. L'article (sécurité par ligne : un article d'un autre espace est invisible, donc introuvable).
  select a.designation, a.unite, f.nom into v_designation, v_unite_lue, v_fournisseur
    from public.articles_fournisseur a left join public.fournisseurs f on f.id = a.fournisseur_id
   where a.id = p_article_fournisseur_id;
  if not found or p_article_fournisseur_id is null then
    raise exception 'Sans équivalent : cet article n''existe pas' using errcode = 'P0001', detail = 'article_introuvable';
  end if;
  v_unite := nullif(btrim(coalesce(v_unite_lue, '')), '');
  v_unite := case when v_unite is not null and public.est_unite_connue(v_unite) then public.normaliser_unite(v_unite) else 'u' end;

  -- 2. L'article est-il libre ? (lecture sans verrou)
  select r.* into v_r from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id;
  v_trouve := found;
  if v_trouve then
    if v_r.valide_le is not null
       or exists (select 1 from public.rapprochements_articles r
                   where r.article_reference_id = v_r.article_reference_id and r.article_fournisseur_id <> p_article_fournisseur_id) then
      raise exception 'Sans équivalent : cet article a déjà un rapprochement ou une suggestion' using errcode = 'P0001', detail = 'deja_rapproche';
    end if;
    -- Suggestion restée seule sur sa référence : l'écran la montre « À rapprocher » ; elle sera remplacée.
    v_ancienne := v_r.article_reference_id;
  end if;

  -- 3. Le nom de l'article interne (les candidats écartés sont lus sans verrou).
  v_base := btrim(regexp_replace(coalesce(v_designation, ''), '\s+', ' ', 'g'));
  v_fournisseur := coalesce(nullif(btrim(regexp_replace(coalesce(v_fournisseur, ''), '\s+', ' ', 'g')), ''), 'fournisseur');
  for v_i in 0..20 loop
    v_suffixe := case when v_i = 0 then '' when v_i = 1 then ' (' || v_fournisseur || ')' else ' (' || v_fournisseur || ') (' || v_i || ')' end;
    v_suffixe := left(v_suffixe, 120);
    v_nom := btrim(rtrim(left(v_base, greatest(120 - char_length(v_suffixe), 0))) || v_suffixe);
    continue when char_length(v_nom) = 0;
    select a.id, a.unite_reference into v_cand_id, v_cand_unite from public.articles_reference a where a.nom_normalise = public.normaliser_texte(v_nom);
    if not found then v_choisi := v_nom; exit; end if;
    -- Un article interne libre (aucun rapprochement en cours d'un AUTRE article) de même unité : on le reprend.
    if public.normaliser_unite(v_cand_unite) = v_unite
       and not exists (select 1 from public.rapprochements_articles r
                        where r.article_reference_id = v_cand_id and r.article_fournisseur_id <> p_article_fournisseur_id) then
      v_choisi := v_nom; exit;
    end if;
  end loop;
  if v_choisi is null then
    raise exception 'Sans équivalent : aucun nom libre pour l''article interne' using errcode = 'P0001', detail = 'nom_deja_pris';
  end if;
  v_ref := public.creer_article_reference(v_choisi, v_unite, p_qui, p_qui_id);

  -- 4. Verrous : les références d'abord (ordre des identifiants), puis les rapprochements en cours (ordre des articles). Puis tout est relu.
  perform 1 from public.articles_reference a where a.id in (v_ancienne, v_ref) order by a.id for update;
  perform 1 from public.rapprochements_articles_tous r
   where r.archive_le is null
     and (r.article_fournisseur_id = p_article_fournisseur_id or r.article_reference_id = v_ref
          or (v_ancienne is not null and r.article_reference_id = v_ancienne))
   order by r.article_fournisseur_id for update;
  select r.* into v_s from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id;
  v_trouve_s := found;
  if v_trouve_s is distinct from v_trouve
     or (v_trouve_s and (v_s.article_reference_id is distinct from v_ancienne or v_s.valide_le is not null))
     or (v_trouve_s and exists (select 1 from public.rapprochements_articles r
                                 where r.article_reference_id = v_ancienne and r.article_fournisseur_id <> p_article_fournisseur_id)) then
    raise exception 'Sans équivalent : le rapprochement de cet article a changé entre-temps' using errcode = 'P0001', detail = 'deja_rapproche';
  end if;
  if exists (select 1 from public.rapprochements_articles r where r.article_reference_id = v_ref and r.article_fournisseur_id <> p_article_fournisseur_id)
     or (select public.normaliser_unite(a.unite_reference) from public.articles_reference a where a.id = v_ref) is distinct from v_unite then
    raise exception 'Sans équivalent : l''article interne a changé entre-temps' using errcode = 'P0001', detail = 'groupe_a_relire';
  end if;

  -- 5. L'écriture : la validation de 031 (coefficient 1, journal « validation », réactivation et désactivation des références).
  perform public.valider_rapprochement(p_article_fournisseur_id, v_ref, 1, p_qui, p_qui_id);
  return v_ref;
end $$;

-- ------------------------------------------------------------------ 3. Droits
revoke all on public.v_td_articles_poids from public, porte, robot_reflets, indicateurs;
grant select on public.v_td_articles_poids to porte, robot_reflets, indicateurs;
do $$ begin
  execute 'revoke all on function public.classe_poids(numeric) from public';
  execute 'grant execute on function public.classe_poids(numeric) to porte, robot_reflets, indicateurs';
  execute 'revoke all on function public.marquer_sans_equivalent(uuid, text, uuid) from public, indicateurs, robot_reflets';
  execute 'grant execute on function public.marquer_sans_equivalent(uuid, text, uuid) to porte';
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
