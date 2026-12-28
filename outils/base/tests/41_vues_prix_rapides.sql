-- 41 : les vues des prix et du « Poids € » rapides (migration 039, 30/11/2026). Données INVENTÉES (espaces espace-a, espace-b, espace-c ;
-- e-mails @exemple.test). Les factures sont datées PAR RAPPORT AU JOUR (table « jour ») : le test reste juste avec le temps.
-- Le cœur : les vues de 039 rendent EXACTEMENT les mêmes lignes que celles d'avant (006 et 035), recopiées MOT POUR MOT ci-dessous en vues temporaires
-- de RÉFÉRENCE (pg_temp.ancien_prix_lignes, pg_temp.ancien_prix_evolution, pg_temp.ancien_poids) : « except all » dans les deux sens = 0 ligne.
-- 039-1 : même résultat sur un jeu de cas (espace-a) et sur peupler (espace-b).
-- 039-2 : même résultat à volume (espace-c : 5 fournisseurs × 130 factures × 6 lignes, chargé par lots de 26 factures, « analyze » entre deux lots).
-- 039-3 : forme du plan (lignes lues par l'index de chaque facture, plus de boucle « factures × lignes » ni « jours × jours »).
-- 039-4 : vitesse (moins de 500 ms et au moins 5 fois plus rapide que la vue de référence).
-- 039-5 : la migration ne change que les deux vues (catalogue relu avant / après le rejeu), v_td_prix_evolution d'abord.
-- 039-6 : colonnes et types identiques, security_invoker, droits (SELECT pour porte, robot_reflets, indicateurs ; rien pour public), hors du registre,
--         chacun des trois rôles lit les quatre vues des prix.
-- 039-7 : isolement entre espaces ; sans espace posé, rien.
-- 039-8 : scripts d'installation (039-avant, 039-apres, 039-revenir) joués ici : aucun écart ; un écart est bien refusé ; retour aux vues de 006 ;
--         puis 039 rejouée.
-- Depuis la migration 045 (30/11/2026, plan « lenteur à grosse base », L1) : la base de départ porte 045 (v_td_prix_lignes lit les rapprochements
-- validés par l'index) ; les preuves 039-1, 039-2, 039-6 et 039-7 portent donc AUSSI sur 045 (même résultat que 006, colonnes, droits, isolement).
-- En plus, la vue de 039 est recopiée mot pour mot (pg_temp.prix_lignes_039) :
-- 045-1 : même résultat que 039 sur le jeu de cas (espace-a, avec un rapprochement SUGGÉRÉ, non validé) et sur peupler (espace-b).
-- 045-2 : même résultat que 039 à volume (espace-c).
-- 045-3 : forme du plan (rapprochements lus par l'index rapprochements_un_en_cours, jamais en entier, plus de « Join Filter » en « lignes ×
--         rapprochements »). Pas de chronomètre (relecture Fable M2).
-- 045-5 : 045 rejouée après 039 : seule v_td_prix_lignes change, security_invoker redit.
-- 045-8 : retours arrière dans l'ordre : 039-revenir REFUSE tant que 045 est là ; 045-revenir remet 039 ; 045-revenir refuse sans 039 ;
--         039-revenir remet 006 ; puis 039 et 045 rejouées (même texte qu'au départ).
-- Durée : une vingtaine de secondes (le jeu du 039-2 et les vues de référence, lentes exprès).
\ir aides.inc
-- 229 d abord : elle reecrit des lecteurs de prix que ce fichier rejoue ou compare.
\ir ../scripts/229-revenir.sql
-- La fenêtre de 12 mois de ce test : la période des Achats (044, 24 mois sans réglage) est réglée à 12 dans les trois espaces.
select pg_temp.regler_periode(e, 12) from unnest(array['espace-a', 'espace-b', 'espace-c']) e;
-- Jamais de blocage sans fin.
set lock_timeout = '20s';
set statement_timeout = '120s';

select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
-- 045-8 : le texte de v_td_prix_lignes installé par les migrations (celui de 045), pour vérifier l'état final après les retours arrière.
create temp table def_depart as select pg_get_viewdef('public.v_td_prix_lignes'::regclass) as lignes;
grant select on jour to public;

-- ------------------------------------------------------------------ Les vues de RÉFÉRENCE (le texte d'avant 039, mot pour mot)
-- 006 l.1213 à 1255 (v_td_prix_lignes), 006 l.1291 à 1379 (v_td_prix_evolution), 035 l.70 à 97 (v_td_articles_poids). Seule la vue lue change de nom
-- (pg_temp.ancien_prix_lignes au lieu de public.v_td_prix_lignes).
create temp view ancien_prix_lignes with (security_invoker = true) as
 SELECT l.id AS ligne_id,
    l.facture_id,
    vf.numero,
    vf.date_ref AS date_prix,
    vf.fournisseur_affiche AS fournisseur,
    COALESCE(fo.siren, f.fournisseur_siren) AS siren,
    e.id AS etablissement_id,
    e.nom_agence,
    e.ville,
    vf.chantier_id,
    vf.chantier,
    l.article_fournisseur_id,
    l.reference_fournisseur,
    l.designation,
    l.designation_normalisee,
    l.unite,
    l.unite_normalisee,
    l.quantite,
    l.montant_ht,
    (l.montant_ht / NULLIF(l.quantite, (0)::numeric)) AS prix_net,
    l.remise_pct,
    COALESCE(rv.article_reference_id, p.article_reference_id) AS article_reference_id,
    ar.nom AS libelle_reference,
    ar.unite_reference,
    COALESCE(rv.coefficient, p.coefficient) AS coefficient,
    ((l.montant_ht / NULLIF(l.quantite, (0)::numeric)) * COALESCE(rv.coefficient, p.coefficient)) AS prix_unite_reference,
    (COALESCE(rv.article_reference_id, p.article_reference_id) IS NOT NULL) AS rapproche,
        CASE
            WHEN (rv.article_fournisseur_id IS NOT NULL) THEN 'valide'::text
            WHEN (p.article_source_id IS NOT NULL) THEN 'automatique'::text
            ELSE NULL::text
        END AS origine_rapprochement
   FROM ((((((((public.lignes_facture l
     JOIN public.v_td_factures vf ON (((vf.facture_id = l.facture_id) AND (vf.statut = 'acceptee'::text) AND (vf.type_document = 'facture'::text) AND (NOT vf.date_future))))
     JOIN public.factures f ON ((f.id = l.facture_id)))
     LEFT JOIN public.etablissements_fournisseur e0 ON ((e0.id = f.etablissement_id)))
     LEFT JOIN public.etablissements_fournisseur e ON ((e.id = COALESCE(e0.fusionne_dans, e0.id))))
     LEFT JOIN public.fournisseurs fo ON ((fo.id = COALESCE(e0.fournisseur_id, f.fournisseur_id))))
     LEFT JOIN public.rapprochements_articles rv ON (((rv.article_fournisseur_id = l.article_fournisseur_id) AND (rv.valide_le IS NOT NULL))))
     LEFT JOIN public.v_td_prix_ponts p ON (((p.article_source_id = l.article_fournisseur_id) AND p.applique AND (rv.article_fournisseur_id IS NULL))))
     LEFT JOIN public.articles_reference ar ON ((ar.id = COALESCE(rv.article_reference_id, p.article_reference_id))))
  WHERE ((l.quantite > (0)::numeric) AND (l.montant_ht > (0)::numeric));
create temp view ancien_prix_evolution with (security_invoker = true) as
 WITH l AS (
         SELECT v_td_prix_lignes.article_fournisseur_id,
            v_td_prix_lignes.date_prix,
            v_td_prix_lignes.fournisseur,
            v_td_prix_lignes.etablissement_id,
            v_td_prix_lignes.unite_normalisee,
            v_td_prix_lignes.quantite,
            v_td_prix_lignes.montant_ht,
            v_td_prix_lignes.prix_net,
            v_td_prix_lignes.article_reference_id,
            v_td_prix_lignes.libelle_reference,
            v_td_prix_lignes.unite_reference,
            v_td_prix_lignes.coefficient,
            v_td_prix_lignes.rapproche,
            v_td_prix_lignes.origine_rapprochement
           FROM pg_temp.ancien_prix_lignes v_td_prix_lignes
          WHERE (v_td_prix_lignes.article_fournisseur_id IS NOT NULL)
        ), jours AS (
         SELECT l.article_fournisseur_id,
            l.date_prix,
            (sum(l.montant_ht) / NULLIF(sum(l.quantite), (0)::numeric)) AS prix_jour
           FROM l
          GROUP BY l.article_fournisseur_id, l.date_prix
        ), bornes AS (
         SELECT jours.article_fournisseur_id,
            min(jours.date_prix) AS date_premier,
            max(jours.date_prix) AS date_dernier,
            count(*) AS nb_dates
           FROM jours
          GROUP BY jours.article_fournisseur_id
        ), tot AS (
         SELECT l.article_fournisseur_id,
            count(*) AS nb_achats,
            min(l.prix_net) AS prix_min,
            max(l.prix_net) AS prix_max,
            sum(l.montant_ht) AS depense,
            sum(l.quantite) AS quantite_totale,
            count(DISTINCT l.etablissement_id) AS nb_agences,
            count(DISTINCT COALESCE(l.unite_normalisee, ''::text)) AS nb_unites,
            min(l.fournisseur) AS fournisseur_ligne,
            (array_agg(l.article_reference_id))[1] AS article_reference_id,
            max(l.libelle_reference) AS libelle_reference,
            max(l.unite_reference) AS unite_reference,
            max(l.coefficient) AS coefficient,
            bool_or(l.rapproche) AS rapproche,
            max(l.origine_rapprochement) AS origine_rapprochement
           FROM l
          GROUP BY l.article_fournisseur_id
        )
 SELECT t.article_fournisseur_id,
    af.fournisseur_id,
    COALESCE(NULLIF(btrim(fo.nom), ''::text), t.fournisseur_ligne) AS fournisseur,
    fo.siren,
    af.reference AS reference_fournisseur,
    af.designation,
    af.unite,
    af.unite_normalisee,
    (t.nb_achats)::integer AS nb_achats,
    (b.nb_dates)::integer AS nb_dates,
    b.date_premier,
    b.date_dernier,
    j1.prix_jour AS prix_premier,
    j2.prix_jour AS prix_dernier,
    t.prix_min,
    t.prix_max,
        CASE
            WHEN (b.nb_dates >= 2) THEN round((((100)::numeric * (j2.prix_jour - j1.prix_jour)) / NULLIF(j1.prix_jour, (0)::numeric)), 2)
            ELSE NULL::numeric
        END AS variation_pct,
    t.depense,
    t.quantite_totale,
    (t.nb_agences)::integer AS nb_agences,
    (t.nb_agences > 1) AS agences_differentes,
    (t.nb_unites)::integer AS nb_unites,
    (t.nb_unites > 1) AS unites_differentes,
    (t.nb_achats < 3) AS peu_de_donnees,
    t.article_reference_id,
    t.libelle_reference,
    t.unite_reference,
    t.coefficient,
    COALESCE(t.rapproche, false) AS rapproche,
    t.origine_rapprochement
   FROM (((((tot t
     JOIN bornes b ON ((b.article_fournisseur_id = t.article_fournisseur_id)))
     JOIN jours j1 ON (((j1.article_fournisseur_id = t.article_fournisseur_id) AND (j1.date_prix = b.date_premier))))
     JOIN jours j2 ON (((j2.article_fournisseur_id = t.article_fournisseur_id) AND (j2.date_prix = b.date_dernier))))
     JOIN public.articles_fournisseur af ON ((af.id = t.article_fournisseur_id)))
     LEFT JOIN public.fournisseurs fo ON ((fo.id = af.fournisseur_id)));
create temp view ancien_poids with (security_invoker = true) as
with lignes as (
  -- Chaque ligne de facture UNE fois (v_td_prix_lignes a des jointures), sur les 12 derniers mois (heure de Paris).
  select distinct on (l.ligne_id) l.ligne_id, l.article_fournisseur_id, l.facture_id, l.montant_ht
    from pg_temp.ancien_prix_lignes l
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
grant select on ancien_prix_lignes, ancien_prix_evolution, ancien_poids to public;
-- 045 : la RÉFÉRENCE « 039 » (texte de v_td_prix_lignes de 039_vues_prix_rapides.sql, mot pour mot ; seul le nom change), pour prouver que 045 rend
-- exactement les mêmes lignes que 039 (en plus de 006, déjà comparée par trois_memes).
create temp view prix_lignes_039 with (security_invoker = true) as
 WITH ponts AS MATERIALIZED (
         SELECT p0.article_source_id, p0.article_reference_id, p0.coefficient
           FROM public.v_td_prix_ponts p0
          WHERE p0.applique
        )
 SELECT l.id AS ligne_id,
    l.facture_id,
    vf.numero,
    vf.date_ref AS date_prix,
    vf.fournisseur_affiche AS fournisseur,
    COALESCE(fo.siren, f.fournisseur_siren) AS siren,
    e.id AS etablissement_id,
    e.nom_agence,
    e.ville,
    vf.chantier_id,
    vf.chantier,
    l.article_fournisseur_id,
    l.reference_fournisseur,
    l.designation,
    l.designation_normalisee,
    l.unite,
    l.unite_normalisee,
    l.quantite,
    l.montant_ht,
    (l.montant_ht / NULLIF(l.quantite, (0)::numeric)) AS prix_net,
    l.remise_pct,
    COALESCE(rv.article_reference_id, p.article_reference_id) AS article_reference_id,
    ar.nom AS libelle_reference,
    ar.unite_reference,
    COALESCE(rv.coefficient, p.coefficient) AS coefficient,
    ((l.montant_ht / NULLIF(l.quantite, (0)::numeric)) * COALESCE(rv.coefficient, p.coefficient)) AS prix_unite_reference,
    (COALESCE(rv.article_reference_id, p.article_reference_id) IS NOT NULL) AS rapproche,
        CASE
            WHEN (rv.article_fournisseur_id IS NOT NULL) THEN 'valide'::text
            WHEN (p.article_source_id IS NOT NULL) THEN 'automatique'::text
            ELSE NULL::text
        END AS origine_rapprochement
   FROM public.v_td_factures vf
     CROSS JOIN LATERAL ( SELECT i.fournisseur_siren, i.etablissement_id, i.fournisseur_id
            FROM public.factures_identite i WHERE i.id = vf.facture_id OFFSET 0) f
     CROSS JOIN LATERAL ( SELECT l0.id, l0.facture_id, l0.article_fournisseur_id, l0.reference_fournisseur, l0.designation, l0.designation_normalisee, l0.unite, l0.unite_normalisee, l0.quantite, l0.montant_ht, l0.remise_pct FROM public.lignes_facture l0
            WHERE l0.facture_id = vf.facture_id AND l0.quantite > 0 AND l0.montant_ht > 0 OFFSET 0) l
     LEFT JOIN public.etablissements_fournisseur e0 ON e0.id = f.etablissement_id
     LEFT JOIN public.etablissements_fournisseur e ON e.id = COALESCE(e0.fusionne_dans, e0.id)
     LEFT JOIN public.fournisseurs fo ON fo.id = COALESCE(e0.fournisseur_id, f.fournisseur_id)
     LEFT JOIN public.rapprochements_articles rv ON rv.article_fournisseur_id = l.article_fournisseur_id AND rv.valide_le IS NOT NULL
     LEFT JOIN ponts p ON p.article_source_id = l.article_fournisseur_id AND rv.article_fournisseur_id IS NULL
     LEFT JOIN public.articles_reference ar ON ar.id = COALESCE(rv.article_reference_id, p.article_reference_id)
  WHERE vf.statut = 'acceptee' AND vf.type_document = 'facture' AND NOT vf.date_future;
grant select on prix_lignes_039 to public;

-- ------------------------------------------------------------------ Les aides
-- facture(fournisseur, siren, numéro, date, lignes jsonb, type) : écrite par le robot (la facture, puis ses lignes) ; la décision vient ensuite.
-- « bourre » : une lecture de la taille d'une vraie (comme sur la vraie base, la ligne de la facture ne tient pas dans une page).
create or replace function pg_temp.facture(p_four_nom text, p_siren text, p_num text, p_date date, p_lignes jsonb, p_type text)
returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_m numeric;
begin
  select coalesce(sum((x ->> 'montant_ht')::numeric), 0) into v_m from jsonb_array_elements(p_lignes) x;
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (p_four_nom, p_num, p_date, v_m, 0, v_m, p_type, jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', p_siren), 'bourre', repeat('x', 3000)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
-- ligne(référence, désignation, quantité, montant, unité)
create or replace function pg_temp.ligne(p_ref text, p_des text, p_q numeric, p_m numeric, p_unite text) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', p_q, 'unite', p_unite,
                            'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
$$;
-- siret(siren, début du NIC) : un SIRET inventé dont la clé de contrôle est bonne.
create or replace function pg_temp.siret(p_siren text, p_debut text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop
    v := p_siren || p_debut || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
-- memes(nouvelle, ancienne, quoi) : même résultat (except all dans les deux sens), et pas à vide. Rend le nombre de lignes.
create or replace function pg_temp.memes(p_nouvelle text, p_ancienne text, p_quoi text) returns bigint language plpgsql as $$
declare v_n bigint; v_m bigint; v_trop bigint; v_moins bigint;
begin
  execute format('select count(*) from %s', p_nouvelle) into v_n;
  execute format('select count(*) from %s', p_ancienne) into v_m;
  execute format('select count(*) from (select * from %s except all select * from %s) x', p_nouvelle, p_ancienne) into v_trop;
  execute format('select count(*) from (select * from %s except all select * from %s) x', p_ancienne, p_nouvelle) into v_moins;
  if v_trop <> 0 or v_moins <> 0 or v_n <> v_m then
    raise exception '% : résultat différent (% lignes, avant %, en trop %, en moins %)', p_quoi, v_n, v_m, v_trop, v_moins;
  end if;
  if v_n = 0 then raise exception '% : 0 ligne, la preuve passerait à vide', p_quoi; end if;
  return v_n;
end $$;
-- trois_memes(quoi) : les trois vues de 039 (et la vue de 035 qui lit v_td_prix_lignes) face à leurs références, dans l'espace posé.
create or replace function pg_temp.trois_memes(p_quoi text) returns text language plpgsql as $$
begin
  return format('lignes=%s evolution=%s poids=%s',
    pg_temp.memes('public.v_td_prix_lignes', 'pg_temp.ancien_prix_lignes', p_quoi || ', v_td_prix_lignes'),
    pg_temp.memes('public.v_td_prix_evolution', 'pg_temp.ancien_prix_evolution', p_quoi || ', v_td_prix_evolution'),
    pg_temp.memes('public.v_td_articles_poids', 'pg_temp.ancien_poids', p_quoi || ', v_td_articles_poids'));
end $$;
-- noeuds(plan json) : tous les nœuds d'un plan « explain (format json) », sous-plans compris.
create or replace function pg_temp.noeuds(p_plan json) returns setof json language sql as $$
  with recursive n(x) as (select p_plan -> 0 -> 'Plan' union all select c from n cross join lateral json_array_elements(n.x -> 'Plans') c)
  select x from n
$$;
create or replace function pg_temp.plan(p_vue text) returns json language plpgsql as $$
declare v json;
begin
  execute format('explain (analyze, format json) select * from %s', p_vue) into v;
  return v;
end $$;
-- duree(vue) : durée d'une lecture complète, en millisecondes (la 2e exécution compte : la 1re chauffe le cache).
create or replace function pg_temp.duree(p_vue text) returns numeric language plpgsql as $$
declare t0 timestamptz; v numeric; i int; n bigint;
begin
  for i in 1..2 loop
    t0 := clock_timestamp();
    execute format('select count(*) from (select * from %s offset 0) x', p_vue) into n;
    v := extract(epoch from clock_timestamp() - t0) * 1000;
  end loop;
  return round(v, 1);
end $$;
-- lot(fournisseur, de, à, graine) : un lot du jeu à volume du 039-2 (recette de charge-par-lots, mesurée le 30/11/2026). ~50 articles par fournisseur
-- (les petits numéros plus souvent), 10 % de lignes sans référence, 5 % d'avoirs, 10 % de factures laissées à valider, dates sur 540 jours.
create or replace function pg_temp.lot(s int, p_de int, p_a int, p_graine float8) returns void language plpgsql as $$
declare v_qui text := 'carl-marqc@exemple.test'; v_qid uuid := gen_random_uuid(); v_j date := (select j from jour);
  n int; k int; v_s text; v_ag uuid; v_four uuid; v_nom text; v_l jsonb; a int; v_f uuid; v_ch uuid;
begin
  perform setseed(p_graine);
  select id into v_ch from public.chantiers limit 1;
  if v_ch is null then v_ch := public.creer_chantier('Chantier banc MARQC', null, 'Client banc', 'Adresse', 1000, 'en_cours', null, null, v_qui); end if;
  v_s := pg_temp.siren('74100' || lpad(s::text, 2, '0'));
  v_nom := 'Fournisseur banc MARQC ' || s;
  select f.id into v_four from public.fournisseurs f where f.siren = v_s;
  if v_four is null then
    select x.agence_id, x.entreprise_id into v_ag, v_four from public.creer_agence_et_fournisseur(pg_temp.siret(v_s, '000'), null, v_nom, 'Agence ' || s, 'Ville', v_qui) x;
  else
    select e.id into v_ag from public.etablissements_fournisseur e where e.fournisseur_id = v_four limit 1;
  end if;
  for n in p_de..p_a loop
    v_l := '[]'::jsonb;
    for k in 1..6 loop
      a := 1 + floor(power(random(), 2) * 50)::int;
      v_l := v_l || jsonb_build_object('reference_fournisseur', case when random() < 0.1 then null else 'REF-' || s || '-' || a end,
               'designation', 'Produit ' || s || ' numero ' || a, 'quantite', 1 + floor(random() * 9), 'unite', 'sac',
               'prix_unitaire_ht', 10, 'montant_ht', round((5 + random() * 400)::numeric, 2), 'taux_tva', 20);
    end loop;
    v_f := pg_temp.facture(v_nom, v_s, 'B-' || s || '-' || n, v_j - floor(random() * 540)::int, v_l, case when random() < 0.05 then 'avoir' else 'facture' end);
    if random() < 0.9 then
      update public.factures set statut = 'acceptee', etablissement_id = v_ag, chantier_id = v_ch, decide_par = v_qui, decide_par_id = v_qid where id = v_f;
    end if;
  end loop;
end $$;
grant execute on function pg_temp.facture(text, text, text, date, jsonb, text), pg_temp.ligne(text, text, numeric, numeric, text),
  pg_temp.siret(text, text), pg_temp.memes(text, text, text), pg_temp.trois_memes(text), pg_temp.noeuds(json), pg_temp.plan(text),
  pg_temp.duree(text), pg_temp.lot(int, int, int, float8) to public;

-- ------------------------------------------------------------------ 039-6 (début) : colonnes, types, security_invoker, droits, registre
do $$
declare r text; d text; v_vue text; v text := '';
begin
  foreach v_vue in array array['v_td_prix_lignes', 'v_td_prix_evolution'] loop
    perform pg_temp.egal(
      (select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' order by a.attnum) from pg_attribute a
        where a.attrelid = ('public.' || v_vue)::regclass and a.attnum > 0 and not a.attisdropped),
      (select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' order by a.attnum) from pg_attribute a
        where a.attrelid = (case v_vue when 'v_td_prix_lignes' then 'pg_temp.ancien_prix_lignes' else 'pg_temp.ancien_prix_evolution' end)::regclass
          and a.attnum > 0 and not a.attisdropped),
      '039-6 : ' || v_vue || ', colonnes et types identiques à la référence');
    perform pg_temp.egal((select count(*)::int from pg_class where relnamespace = 'public'::regnamespace and relname = v_vue
                            and 'security_invoker=true' = any (reloptions)), 1, '039-6 : ' || v_vue || ' en security_invoker');
    perform pg_temp.egal((select count(*)::int from pg_temp.registre() where nom_table = v_vue), 0, '039-6 : ' || v_vue || ' hors du registre');
    foreach r in array array['porte', 'robot_reflets', 'indicateurs'] loop
      foreach d in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
        if has_table_privilege(r, 'public.' || v_vue, d) is distinct from (d = 'SELECT') then v := v || format(' %s/%s/%s', v_vue, r, d); end if;
      end loop;
    end loop;
    if has_table_privilege('public', 'public.' || v_vue, 'SELECT') then v := v || format(' %s/public/SELECT', v_vue); end if;
  end loop;
  if v <> '' then raise exception '039-6 : droits faux :%', v; end if;
end $$;

-- ------------------------------------------------------------------ 039-1 : le jeu de cas (espace-b par peupler, espace-a à la main)
set role porte;
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7410001');
create temp table p41 (nom text primary key, id uuid);
grant select, insert, update on ids_b, p41 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p41 where nom = p $$;
create or replace function pg_temp.article(p_ref text) returns uuid language sql as $$
  select a.id from public.articles_fournisseur a where a.fournisseur_id = pg_temp.id('FOUR') and a.reference = p_ref
$$;
grant execute on function pg_temp.id(text), pg_temp.article(text) to public;

select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare
  v_qui text := 'alice-marqa@exemple.test'; v_qid uuid := gen_random_uuid(); v_j date := (select j from jour);
  v_s text := pg_temp.siren('7410011'); v_s2 text := pg_temp.siren('7410021'); v_four text := 'Fournisseur PRIX MARQA';
  v_ag1 uuid; v_ag2 uuid; v_ag3 uuid; v_four_id uuid; v_ag_e uuid; v_four_e uuid; v_ch uuid; v_ref uuid;
  f1 uuid; f2 uuid; f3 uuid; f4 uuid; f_vieux uuid; f_ref uuid; f_av uuid; f_rouv uuid; f_fut uuid; f_test uuid; f_essai uuid; f_date uuid; f_type uuid;
begin
  -- Un fournisseur, trois agences (la 2e sera fusionnée dans la 1re), un chantier.
  select a.agence_id, a.entreprise_id into v_ag1, v_four_id from public.creer_agence_et_fournisseur(pg_temp.siret(v_s, '000'), null, v_four, 'Agence Nord', 'Ville', v_qui) a;
  select a.agence_id into v_ag2 from public.creer_agence_et_fournisseur(pg_temp.siret(v_s, '001'), null, v_four, 'Agence Sud', 'Ville', v_qui) a;
  select a.agence_id into v_ag3 from public.creer_agence_et_fournisseur(pg_temp.siret(v_s, '002'), null, v_four, 'Agence Est', 'Ville', v_qui) a;
  v_ch := public.creer_chantier('Chantier PRIX MARQA', null, 'Client MARQA', 'Adresse MARQA', 1000, 'en_cours', null, null, v_qui);
  insert into p41 values ('FOUR', v_four_id), ('AG1', v_ag1), ('AG2', v_ag2), ('AG3', v_ag3);
  -- X : acheté à plusieurs dates (dont 2 lignes le même jour à des prix différents, et une 2e facture ce jour-là) ; Y : une seule date ; Z : deux dates ;
  -- V : rapproché validé, coefficient 2,5 ; U : deux unités (sac puis kg) ; Q0 : quantité 0 ; M0 : montant 0 ;
  -- (pas de ligne SANS article : l'acceptation rattache chaque ligne à un article, rattachement_impossible sinon) ;
  -- « Produit pont MARQA » : sans référence, relié par un « pont » à la cible REF-PONT (achetée il y a 13 mois).
  f1 := pg_temp.facture(v_four, v_s, 'PX-1', v_j - 100, jsonb_build_array(pg_temp.ligne('REF-X', 'Produit X MARQA', 10, 100, 'sac'),
          pg_temp.ligne('REF-Z', 'Produit Z MARQA', 2, 50, 'sac'), pg_temp.ligne('REF-V', 'Produit V MARQA', 4, 40, 'u')), 'facture');
  f2 := pg_temp.facture(v_four, v_s, 'PX-2', v_j - 50, jsonb_build_array(pg_temp.ligne('REF-X', 'Produit X MARQA', 5, 60, 'sac'),
          pg_temp.ligne('REF-U', 'Produit U MARQA', 1, 10, 'sac'), pg_temp.ligne('REF-Q0', 'Produit Q0 MARQA', 0, 10, 'sac'),
          pg_temp.ligne('REF-M0', 'Produit M0 MARQA', 3, 0, 'sac'), pg_temp.ligne('REF-V', 'Produit V MARQA', 2, 26, 'u')), 'facture');
  f3 := pg_temp.facture(v_four, v_s, 'PX-3', v_j - 10, jsonb_build_array(pg_temp.ligne('REF-X', 'Produit X MARQA', 2, 30, 'sac'),
          pg_temp.ligne('REF-X', 'Produit X MARQA', 3, 60, 'sac'), pg_temp.ligne('REF-Z', 'Produit Z MARQA', 1, 30, 'sac'),
          pg_temp.ligne('REF-U', 'Produit U MARQA', 2, 18, 'kg'),
          pg_temp.ligne('REF-Y', 'Produit Y MARQA', 1, 20, 'sac'), pg_temp.ligne(null, 'Produit pont MARQA', 1, 5, 'sac')), 'facture');
  f4 := pg_temp.facture(v_four, v_s, 'PX-4', v_j - 10, jsonb_build_array(pg_temp.ligne('REF-X', 'Produit X MARQA', 1, 12, 'sac')), 'facture');
  f_vieux := pg_temp.facture(v_four, v_s, 'PX-VIEUX', v_j - 400, jsonb_build_array(pg_temp.ligne('REF-X', 'Produit X MARQA', 1, 8, 'sac'),
          pg_temp.ligne('REF-PONT', 'Produit pont MARQA', 1, 400, 'sac')), 'facture');
  -- Ce qui ne compte pas : refusée, avoir, rouverte (à valider), date future, marquée test, fournisseur de test.
  f_ref := pg_temp.facture(v_four, v_s, 'PX-REF', v_j - 5, jsonb_build_array(pg_temp.ligne('REF-X', 'Produit X MARQA', 1, 999, 'sac')), 'facture');
  f_av := pg_temp.facture(v_four, v_s, 'PX-AV', v_j - 5, jsonb_build_array(pg_temp.ligne('REF-X', 'Produit X MARQA', 1, 51, 'sac')), 'avoir');
  f_rouv := pg_temp.facture(v_four, v_s, 'PX-ROUV', v_j - 6, jsonb_build_array(pg_temp.ligne('REF-X', 'Produit X MARQA', 1, 777, 'sac')), 'facture');
  f_fut := pg_temp.facture(v_four, v_s, 'PX-FUT', v_j + 5, jsonb_build_array(pg_temp.ligne('REF-X', 'Produit X MARQA', 1, 555, 'sac')), 'facture');
  f_test := pg_temp.facture(v_four, v_s, 'PX-TEST', v_j - 7, jsonb_build_array(pg_temp.ligne('REF-X', 'Produit X MARQA', 1, 444, 'sac')), 'facture');
  -- Corrections à la main (factures_corrections, par la vue factures) : la date (de j-30 à j-20), le type (facture → avoir).
  f_date := pg_temp.facture(v_four, v_s, 'PX-DATE', v_j - 30, jsonb_build_array(pg_temp.ligne('REF-X', 'Produit X MARQA', 2, 22, 'sac')), 'facture');
  f_type := pg_temp.facture(v_four, v_s, 'PX-TYPE', v_j - 15, jsonb_build_array(pg_temp.ligne('REF-Z', 'Produit Z MARQA', 1, 99, 'sac')), 'facture');
  update public.factures set date_facture = v_j - 20 where id = f_date;
  update public.factures set type_document = 'avoir' where id = f_type;
  -- Un 2e fournisseur, qui deviendra « fournisseur de test ».
  select a.agence_id, a.entreprise_id into v_ag_e, v_four_e
    from public.creer_agence_et_fournisseur(pg_temp.siret(v_s2, '000'), null, 'Fournisseur ESSAI MARQA', 'Agence essai', 'Ville', v_qui) a;
  f_essai := pg_temp.facture('Fournisseur ESSAI MARQA', v_s2, 'PE-1', v_j - 7, jsonb_build_array(pg_temp.ligne('REF-E', 'Produit E MARQA', 1, 33, 'sac')), 'facture');
  -- Les décisions (l'agence 2 avant sa fusion : une agence fusionnée est inactive).
  update public.factures set statut = 'acceptee', etablissement_id = v_ag1, chantier_id = v_ch, decide_par = v_qui, decide_par_id = v_qid
   where id in (f1, f4, f_vieux, f_ref, f_av, f_rouv, f_fut, f_test, f_date, f_type);
  update public.factures set statut = 'acceptee', etablissement_id = v_ag2, decide_par = v_qui, decide_par_id = v_qid where id = f2;
  update public.factures set statut = 'acceptee', etablissement_id = v_ag3, decide_par = v_qui, decide_par_id = v_qid where id = f3;
  update public.factures set statut = 'acceptee', etablissement_id = v_ag_e, decide_par = v_qui, decide_par_id = v_qid where id = f_essai;
  perform public.rouvrir_facture(f_ref, 'Erreur 039', v_qui, v_qid);
  update public.factures set statut = 'refusee', motif_refus = 'Refus 039', decide_par = v_qui, decide_par_id = v_qid where id = f_ref;
  perform public.rouvrir_facture(f_rouv, 'Erreur 039', v_qui, v_qid);
  perform public.marquer_test_facture(f_test, true, v_qui, v_qid);
  perform public.modifier_fournisseur(v_four_e, '{"essai": true}', v_qui);
  perform public.fusionner_agence(v_ag2, v_ag1, v_qui, v_qid);
  insert into p41 values ('X', pg_temp.article('REF-X')), ('Y', pg_temp.article('REF-Y')), ('Z', pg_temp.article('REF-Z')), ('V', pg_temp.article('REF-V')),
    ('U', pg_temp.article('REF-U')), ('PONT_CIBLE', pg_temp.article('REF-PONT')), ('F_DATE', f_date), ('F_TYPE', f_type), ('F_FUT', f_fut);
  insert into p41 values ('PONT', (select a.id from public.articles_fournisseur a where a.fournisseur_id = v_four_id and a.reference is null
                                     and a.designation = 'Produit pont MARQA'));
  -- Le « pont » (la cible est rapprochée, la ligne sans référence prend son prix) et un rapprochement validé de coefficient 2,5.
  v_ref := public.creer_article_reference('Produit pont de référence MARQA', 'sac', v_qui);
  perform public.valider_rapprochement(pg_temp.id('PONT_CIBLE'), v_ref, 1, v_qui);
  v_ref := public.creer_article_reference('Produit V de référence MARQA', 'u', v_qui);
  perform public.valider_rapprochement(pg_temp.id('V'), v_ref, 2.5, v_qui);
end $$;

-- 039-1 : le jeu contient bien chaque cas (sinon la comparaison prouverait moins qu'annoncé).
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_ponts where article_source_id = pg_temp.id('PONT') and applique), 1, '039-1 départ : le pont est appliqué');
  perform pg_temp.egal((select origine_rapprochement from public.v_td_prix_lignes where article_fournisseur_id = pg_temp.id('PONT')), 'automatique', '039-1 départ : ligne du pont');
  perform pg_temp.egal((select coefficient from public.v_td_prix_evolution where article_fournisseur_id = pg_temp.id('V')), 2.5::numeric, '039-1 départ : coefficient 2,5');
  perform pg_temp.egal((select nb_dates || '/' || coalesce(variation_pct::text, 'nul') from public.v_td_prix_evolution where article_fournisseur_id = pg_temp.id('Y')),
                       '1/nul', '039-1 départ : Y, une date, pas de variation');
  perform pg_temp.egal((select nb_dates from public.v_td_prix_evolution where article_fournisseur_id = pg_temp.id('Z')), 2, '039-1 départ : Z, deux dates (PX-TYPE est devenue un avoir)');
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_lignes where article_fournisseur_id = pg_temp.id('X') and date_prix = (select j from jour) - 10), 3,
                       '039-1 départ : X, trois lignes le même jour (deux prix sur PX-3, une sur PX-4)');
  perform pg_temp.egal((select nb_dates || '/' || agences_differentes from public.v_td_prix_evolution where article_fournisseur_id = pg_temp.id('X')), '5/true',
                       '039-1 départ : X à 5 dates (dont celle corrigée et celle d''il y a 13 mois), deux agences (la 2e fusionnée dans la 1re)');
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_lignes where facture_id = pg_temp.id('F_DATE') and date_prix = (select j from jour) - 20), 1,
                       '039-1 départ : la date corrigée compte');
  perform pg_temp.egal((select unites_differentes from public.v_td_prix_evolution where article_fournisseur_id = pg_temp.id('U')), true, '039-1 départ : U en deux unités');
  perform pg_temp.egal((select count(distinct etablissement_id)::int from public.v_td_prix_lignes where etablissement_id = pg_temp.id('AG2')), 0,
                       '039-1 départ : l''agence fusionnée est remplacée par sa cible');
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_lignes where montant_ht in (999, 51, 777, 555, 444, 33, 99)), 0,
                       '039-1 départ : refusée, avoir, rouverte, future, test, fournisseur de test, type corrigé : rien ne compte');
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_lignes where quantite = 0 or montant_ht = 0), 0, '039-1 départ : quantité 0 et montant 0 écartés');
  perform pg_temp.egal((select achete_ht_12_mois from public.v_td_articles_poids where article_fournisseur_id = pg_temp.id('PONT_CIBLE')), 0::numeric,
                       '039-1 départ : la cible du pont, achetée il y a 13 mois, à 0 € sur 12 mois');
end $$;

-- 039-1 : même résultat, dans chaque espace.
do $$ begin perform pg_temp.trois_memes('039-1 : espace-a'); end $$;
select pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
do $$ begin perform pg_temp.trois_memes('039-1 : espace-b'); end $$;

-- ------------------------------------------------------------------ 045-1 : même résultat que la vue de 039 (jeu de cas), rapprochement SUGGÉRÉ compris
-- Y reçoit une suggestion (rapprochement en cours, valide_le vide) : ni la jointure de 039 ni celle de 045 ne la prennent pour un rapprochement validé.
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_qui text := 'alice-marqa@exemple.test';
begin
  perform public.suggerer_rapprochement(pg_temp.id('Y'), public.creer_article_reference('Produit Y de référence MARQA', 'sac', v_qui), 1, v_qui);
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_fournisseur_id = pg_temp.id('Y') and valide_le is null), 1,
                       '045-1 départ : Y a un rapprochement suggéré, non validé');
  perform pg_temp.egal((select string_agg(distinct coalesce(origine_rapprochement, 'aucune') || '/' || rapproche, ',') from public.v_td_prix_lignes
                         where article_fournisseur_id = pg_temp.id('Y')), 'aucune/false', '045-1 : la suggestion de Y ne compte pas comme validée');
  perform pg_temp.egal((select string_agg(distinct origine_rapprochement || '/' || coefficient, ',') from public.v_td_prix_lignes
                         where article_fournisseur_id = pg_temp.id('V')), 'valide/2.5', '045-1 : V, rapprochement validé de coefficient 2,5');
  perform pg_temp.memes('public.v_td_prix_lignes', 'pg_temp.prix_lignes_039', '045-1 : espace-a, face à 039');
  perform pg_temp.trois_memes('045-1 : espace-a, face à 006');
end $$;
select pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
do $$ begin perform pg_temp.memes('public.v_td_prix_lignes', 'pg_temp.prix_lignes_039', '045-1 : espace-b, face à 039'); end $$;

-- ------------------------------------------------------------------ 039-7 : isolement
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
create temp table vu_a as
  select 'lignes'::text as vue, ligne_id as id from public.v_td_prix_lignes
  union all select 'evolution', article_fournisseur_id from public.v_td_prix_evolution
  union all select 'poids', article_fournisseur_id from public.v_td_articles_poids;
grant select on vu_a to public;
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_lignes l join ids_b b on b.facture_id = l.facture_id), 0, '039-7 : A ne voit aucune ligne de B');
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_evolution e join ids_b b on b.article_id = e.article_fournisseur_id), 0, '039-7 : A ne voit pas l''évolution de B');
  perform pg_temp.egal((select count(*)::int from public.v_td_articles_poids p join ids_b b on b.article_id = p.article_fournisseur_id), 0, '039-7 : A ne voit pas le poids de B');
end $$;
select pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_lignes where facture_id = (select facture_id from ids_b)), 1, '039-7 : B voit sa ligne');
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_lignes l join vu_a a on a.vue = 'lignes' and a.id = l.ligne_id), 0, '039-7 : B ne voit aucune ligne de A');
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_evolution e join vu_a a on a.vue = 'evolution' and a.id = e.article_fournisseur_id), 0,
                       '039-7 : B ne voit pas l''évolution de A');
  perform pg_temp.egal((select count(*)::int from public.v_td_articles_poids p join vu_a a on a.vue = 'poids' and a.id = p.article_fournisseur_id), 0,
                       '039-7 : B ne voit pas le poids de A');
end $$;
select pg_temp.entrer('', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_lignes) + (select count(*)::int from public.v_td_prix_evolution)
                         + (select count(*)::int from public.v_td_articles_poids), 0, '039-7 : sans espace posé, rien');
end $$;

-- ------------------------------------------------------------------ 039-6 (fin) : chacun des trois rôles lit les quatre vues des prix, dans son espace
reset role;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
create temp table lus (role text, vue text, n bigint);
grant select, insert on lus to public;
set role porte;
insert into lus select 'porte', v, x from (values ('v_td_prix_lignes', (select count(*) from public.v_td_prix_lignes)), ('v_td_prix_evolution', (select count(*) from public.v_td_prix_evolution)),
  ('v_td_articles_poids', (select count(*) from public.v_td_articles_poids)), ('v_td_prix_controle_6mois', (select count(*) from public.v_td_prix_controle_6mois))) t(v, x);
reset role;
set role robot_reflets;
insert into lus select 'robot_reflets', v, x from (values ('v_td_prix_lignes', (select count(*) from public.v_td_prix_lignes)), ('v_td_prix_evolution', (select count(*) from public.v_td_prix_evolution)),
  ('v_td_articles_poids', (select count(*) from public.v_td_articles_poids)), ('v_td_prix_controle_6mois', (select count(*) from public.v_td_prix_controle_6mois))) t(v, x);
reset role;
set role indicateurs;
insert into lus select 'indicateurs', v, x from (values ('v_td_prix_lignes', (select count(*) from public.v_td_prix_lignes)), ('v_td_prix_evolution', (select count(*) from public.v_td_prix_evolution)),
  ('v_td_articles_poids', (select count(*) from public.v_td_articles_poids)), ('v_td_prix_controle_6mois', (select count(*) from public.v_td_prix_controle_6mois))) t(v, x);
reset role;
do $$ begin
  perform pg_temp.egal((select string_agg(role || ':' || vue, ' ' order by role, vue) from lus where n = 0), null::text, '039-6 : vue lue à vide par un rôle');
  perform pg_temp.egal((select count(distinct n)::int from lus where vue = 'v_td_prix_lignes'), 1, '039-6 : les trois rôles voient les mêmes lignes');
  perform pg_temp.egal((select count(*)::int from lus), 12, '039-6 : trois rôles × quatre vues');
end $$;

-- ------------------------------------------------------------------ 039-2 : même résultat à volume (espace-c, chargé par lots de 26 factures)
-- En un seul bloc sans « analyze », le chargement prend des minutes (le planificateur croit les tables vides) ; par lots, quelques secondes.
set role porte;
select pg_temp.entrer('espace-c', 'carl-marqc@exemple.test');
select stmt from (
  select s, k, x.o, x.stmt
    from generate_series(1, 5) s cross join generate_series(0, 4) k
    cross join lateral (values (1, format('select pg_temp.lot(%s, %s, %s, %s)', s, 26 * k + 1, 26 * k + 26, round((0.01 * s + 0.002 * k)::numeric, 3))),
                               (2, 'reset role'), (3, 'analyze'), (4, 'set role porte')) x(o, stmt)
) q order by s, k, o
\gexec
do $$
declare v_qui text := 'carl-marqc@exemple.test'; r record; v_ref uuid;
begin
  -- Un tiers des articles avec référence, rapprochés (validés).
  perform setseed(0.5);
  for r in select af.id, af.designation from public.articles_fournisseur af where af.reference is not null and random() < 0.33 order by af.id loop
    v_ref := public.creer_article_reference('Interne ' || r.designation || ' ' || left(r.id::text, 4), 'sac', v_qui);
    perform public.valider_rapprochement(r.id, v_ref, 1, v_qui);
  end loop;
end $$;
reset role;
analyze;
set role porte;
do $$ begin
  perform pg_temp.egal((select count(*) >= 600 from public.factures), true, '039-2 départ : au moins 600 factures');
  perform pg_temp.egal((select count(*) >= 3000 from public.v_td_prix_lignes), true, '039-2 départ : au moins 3 000 lignes qui comptent');
  perform pg_temp.egal((select count(*) >= 200 from public.v_td_prix_evolution), true, '039-2 départ : au moins 200 articles achetés');
  perform pg_temp.egal((select count(*) > 0 from public.v_td_prix_lignes where origine_rapprochement = 'valide'), true, '039-2 départ : des articles rapprochés');
  perform pg_temp.egal((select count(*) > 0 from public.v_td_prix_lignes where origine_rapprochement = 'automatique'), true, '039-2 départ : des ponts');
  perform pg_temp.trois_memes('039-2 : espace-c, à volume');
end $$;
-- 045-2 : même résultat que la vue de 039, à volume (un tiers des articles rapprochés et validés).
do $$ begin perform pg_temp.memes('public.v_td_prix_lignes', 'pg_temp.prix_lignes_039', '045-2 : espace-c, à volume, face à 039'); end $$;

-- ------------------------------------------------------------------ 039-3 : forme du plan (jeu du 039-2, après analyze, rôle porte)
-- a : plus de lecture complète des lignes de facture répétée ; b : les lignes de chaque facture lues par l'index ; c : plus de « Rows Removed by Join
-- Filter » au-delà de 500 000 ; d : aucun nœud exécuté plus de fois qu'il n'y a de lignes (plus de boucle « factures × lignes ») ; les « ponts » calculés
-- UNE fois ; v_td_prix_evolution : plus de CTE relue en boucle (« jours × jours »), sauf la petite liste des ponts de v_td_prix_lignes.
do $$
declare v json; v_vue text; v_n numeric := (select count(*) from public.v_td_prix_lignes);
begin
  v := pg_temp.plan('public.v_td_prix_lignes');
  perform pg_temp.egal((select string_agg(x ->> 'Relation Name' || ' loops=' || (x ->> 'Actual Loops'), ', ') from pg_temp.noeuds(v) x
                          where x ->> 'Node Type' = 'Seq Scan' and x ->> 'Relation Name' in ('lignes_facture_lues', 'lignes_facture_articles')
                            and (x ->> 'Actual Loops')::numeric > 1), null::text,
                       '039-3 a : v_td_prix_lignes, lignes de facture relues en entier à chaque tour');
  perform pg_temp.egal((select count(*) > 0 from pg_temp.noeuds(v) x where x ->> 'Node Type' in ('Index Scan', 'Index Only Scan', 'Bitmap Index Scan')
                          and x ->> 'Index Name' = 'lignes_facture_facture_idx'), true, '039-3 b : v_td_prix_lignes lit les lignes par lignes_facture_facture_idx');
  perform pg_temp.egal((select string_agg(x ->> 'Actual Loops', ',') from pg_temp.noeuds(v) x where x ->> 'Subplan Name' = 'CTE ponts'), '1',
                       '039-3 : v_td_prix_lignes calcule les ponts une seule fois');
  foreach v_vue in array array['public.v_td_prix_lignes', 'public.v_td_prix_evolution', 'public.v_td_articles_poids'] loop
    if v_vue <> 'public.v_td_prix_lignes' then v := pg_temp.plan(v_vue); end if;
    perform pg_temp.egal((select max((x ->> 'Rows Removed by Join Filter')::numeric) > 500000 from pg_temp.noeuds(v) x), false,
                         '039-3 c : ' || v_vue || ', plus de « Rows Removed by Join Filter » au-delà de 500 000');
    perform pg_temp.egal((select string_agg(coalesce(x ->> 'Relation Name', x ->> 'Node Type') || ' loops=' || (x ->> 'Actual Loops'), ', ') from pg_temp.noeuds(v) x
                            where (x ->> 'Actual Loops')::numeric > v_n), null::text,
                         format('039-3 d : %s, aucun nœud exécuté plus de %s fois (le nombre de lignes)', v_vue, v_n));
    if v_vue = 'public.v_td_prix_evolution' then
      perform pg_temp.egal((select string_agg(coalesce(x ->> 'CTE Name', '?') || ' loops=' || (x ->> 'Actual Loops'), ', ') from pg_temp.noeuds(v) x
                              where x ->> 'Node Type' = 'CTE Scan' and x ->> 'CTE Name' is distinct from 'ponts' and (x ->> 'Actual Loops')::numeric > 1), null::text,
                           '039-3 : v_td_prix_evolution, plus de CTE relue en boucle');
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------------ 045-3 : forme du plan de 045 (jeu du 039-2, après analyze, rôle porte)
-- Hors du calcul des « ponts » (CTE ponts, qui lit aussi les rapprochements, une seule fois), chaque lecture de rapprochements_articles_tous est la
-- recherche du rapprochement D'UNE ligne : a : sa condition porte sur l'article de la ligne (article_fournisseur_id = …, par l'index
-- rapprochements_un_en_cours quand la table est grosse, par un filtre quand elle est petite) ; b : elle rend au plus une ligne par tour (au plus un
-- rapprochement en cours par article). La vue de 039, elle, relisait TOUS les rapprochements à chaque ligne puis les écartait par un « Join Filter »
-- (« lignes × rapprochements » : 950 millions de comparaisons à 45 000 factures). Pas de chronomètre ici (relecture Fable M2 : un test au chronomètre
-- est instable sur GitHub) : la vitesse est mesurée à part, sur une base jetable de 45 000 factures (chiffres dans la PR).
create or replace function pg_temp.noeuds_hors_ponts(p_plan json) returns setof json language sql as $$
  with recursive n(x) as (select p_plan -> 0 -> 'Plan'
                          union all
                          select c from n cross join lateral json_array_elements(n.x -> 'Plans') c where c ->> 'Subplan Name' is distinct from 'CTE ponts')
  select x from n
$$;
grant execute on function pg_temp.noeuds_hors_ponts(json) to public;
do $$
declare v json;
begin
  v := pg_temp.plan('public.v_td_prix_lignes');
  perform pg_temp.egal((select count(*) > 0 from pg_temp.noeuds_hors_ponts(v) x where x ->> 'Relation Name' = 'rapprochements_articles_tous'), true,
                       '045-3 départ : le plan lit bien les rapprochements (sinon la preuve passerait à vide)');
  perform pg_temp.egal((select string_agg(x ->> 'Node Type' || ' ' || coalesce(x ->> 'Index Cond', x ->> 'Filter', '(aucune condition)'), ' | ')
                          from pg_temp.noeuds_hors_ponts(v) x
                         where x ->> 'Relation Name' = 'rapprochements_articles_tous'
                           and coalesce(x ->> 'Index Cond', '') || ' ' || coalesce(x ->> 'Filter', '') !~ 'article_fournisseur_id = '), null::text,
                       '045-3 a : une lecture des rapprochements qui ne cherche pas l''article de la ligne');
  perform pg_temp.egal((select string_agg(x ->> 'Node Type' || ' rows=' || (x ->> 'Actual Rows') || ' loops=' || (x ->> 'Actual Loops'), ' | ')
                          from pg_temp.noeuds_hors_ponts(v) x
                         where x ->> 'Relation Name' = 'rapprochements_articles_tous' and (x ->> 'Actual Rows')::numeric > 1), null::text,
                       '045-3 b : une lecture des rapprochements rend plus d''une ligne par tour');
end $$;

-- ------------------------------------------------------------------ 039-4 : vitesse (même jeu ; 2e exécution)
do $$
declare v_n text; v_a text; d_n numeric; d_a numeric; v_msg text := '';
begin
  foreach v_n in array array['public.v_td_prix_lignes', 'public.v_td_prix_evolution', 'public.v_td_articles_poids'] loop
    v_a := case v_n when 'public.v_td_prix_lignes' then 'pg_temp.ancien_prix_lignes' when 'public.v_td_prix_evolution' then 'pg_temp.ancien_prix_evolution'
                    else 'pg_temp.ancien_poids' end;
    d_n := pg_temp.duree(v_n);
    d_a := pg_temp.duree(v_a);
    raise notice '039-4 : % en % ms (avant : % ms)', v_n, d_n, d_a;
    if d_n >= 500 then v_msg := v_msg || format(' %s : %s ms (au moins 500 ms) ;', v_n, d_n); end if;
    if d_a < 5 * greatest(d_n, 0.1) then v_msg := v_msg || format(' %s : %s ms contre %s ms avant (moins de 5 fois plus rapide) ;', v_n, d_n, d_a); end if;
  end loop;
  if v_msg <> '' then raise exception '039-4 : trop lent :%', v_msg; end if;
end $$;

-- ------------------------------------------------------------------ 039-8 et 039-5 : les scripts d'installation, joués sur la base jetable
-- Comme à l'installation : compte propriétaire des tables (reset role), un espace à la fois.
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/039-avant.sql
select pg_temp.entrer('espace-b', 'migration');
\ir ../scripts/039-avant.sql
select pg_temp.entrer('espace-c', 'migration');
\ir ../scripts/039-avant.sql
-- 039-5 : ce que la migration change, relu dans le catalogue (toute ligne écrite après ce point a un xmin plus récent).
create temp table repere as select pg_current_xact_id()::text::bigint as xid, (select count(*) from public.journal_modifications) as nb_journal;
\ir ../migrations/039_vues_prix_rapides.sql
do $$
declare v_x bigint := (select xid from repere); v_vues oid[] := array['public.v_td_prix_evolution'::regclass, 'public.v_td_prix_lignes'::regclass]::oid[];
begin
  perform pg_temp.egal(current_setting('app.utilisateur'), '', '039-5 : app.utilisateur remis à vide en sortant');
  -- Les deux règles (le texte des vues) réécrites, v_td_prix_evolution AVANT v_td_prix_lignes.
  perform pg_temp.egal((select string_agg(ev_class::regclass::text, ' puis ' order by xmin::text::bigint) from pg_rewrite where xmin::text::bigint > v_x),
                       'v_td_prix_evolution puis v_td_prix_lignes', '039-5 : seules les deux vues, la vue qui lit d''abord');
  perform pg_temp.egal((select string_agg(oid::regclass::text, ', ') from pg_class where xmin::text::bigint > v_x and oid <> all (v_vues)), null::text,
                       '039-5 : aucune autre table, vue ou index touché');
  perform pg_temp.egal((select string_agg(attrelid::regclass::text || '.' || attname, ', ') from pg_attribute where xmin::text::bigint > v_x and attrelid <> all (v_vues)),
                       null::text, '039-5 : aucune colonne touchée');
  perform pg_temp.egal((select string_agg(oid::regprocedure::text, ', ') from pg_proc where xmin::text::bigint > v_x), null::text, '039-5 : aucune fonction touchée');
  perform pg_temp.egal((select string_agg(tgname, ', ') from pg_trigger where xmin::text::bigint > v_x), null::text, '039-5 : aucun déclencheur touché');
  perform pg_temp.egal((select string_agg(indexrelid::regclass::text, ', ') from pg_index where xmin::text::bigint > v_x), null::text, '039-5 : aucun index touché');
  perform pg_temp.egal((select string_agg(conname, ', ') from pg_constraint where xmin::text::bigint > v_x), null::text, '039-5 : aucune contrainte touchée');
  perform pg_temp.egal((select string_agg(polname, ', ') from pg_policy where xmin::text::bigint > v_x), null::text, '039-5 : aucune règle de sécurité par ligne touchée');
  perform pg_temp.egal((select count(*) from public.journal_modifications), (select nb_journal from repere), '039-5 : aucune donnée écrite (journal inchangé)');
end $$;
-- 045-5 : tout rejeu va jusqu'à la DERNIÈRE : 045 rejouée après 039. Seule v_td_prix_lignes est réécrite ; rien d'autre (catalogue relu, journal).
create temp table repere_045 as select pg_current_xact_id()::text::bigint as xid, (select count(*) from public.journal_modifications) as nb_journal;
\ir ../migrations/045_prix_lignes_rapprochements_rapides.sql
do $$
declare v_x bigint := (select xid from repere_045); v_vue oid := 'public.v_td_prix_lignes'::regclass;
begin
  perform pg_temp.egal(current_setting('app.utilisateur'), '', '045-5 : app.utilisateur remis à vide en sortant');
  perform pg_temp.egal((select string_agg(ev_class::regclass::text, ', ') from pg_rewrite where xmin::text::bigint > v_x), 'v_td_prix_lignes',
                       '045-5 : seule v_td_prix_lignes est réécrite');
  perform pg_temp.egal(pg_get_viewdef('public.v_td_prix_lignes'::regclass) ~* 'rapprochements_articles r0', true, '045-5 : la jointure latérale de 045 est en place');
  perform pg_temp.egal((select string_agg(oid::regclass::text, ', ') from pg_class where xmin::text::bigint > v_x and oid <> v_vue), null::text,
                       '045-5 : aucune autre table, vue ou index touché');
  perform pg_temp.egal((select string_agg(attrelid::regclass::text || '.' || attname, ', ') from pg_attribute where xmin::text::bigint > v_x and attrelid <> v_vue),
                       null::text, '045-5 : aucune colonne touchée');
  perform pg_temp.egal((select string_agg(oid::regprocedure::text, ', ') from pg_proc where xmin::text::bigint > v_x), null::text, '045-5 : aucune fonction touchée');
  perform pg_temp.egal((select string_agg(tgname, ', ') from pg_trigger where xmin::text::bigint > v_x), null::text, '045-5 : aucun déclencheur touché');
  perform pg_temp.egal((select string_agg(indexrelid::regclass::text, ', ') from pg_index where xmin::text::bigint > v_x), null::text, '045-5 : aucun index touché');
  perform pg_temp.egal((select string_agg(conname, ', ') from pg_constraint where xmin::text::bigint > v_x), null::text, '045-5 : aucune contrainte touchée');
  perform pg_temp.egal((select string_agg(polname, ', ') from pg_policy where xmin::text::bigint > v_x), null::text, '045-5 : aucune règle de sécurité par ligne touchée');
  perform pg_temp.egal((select count(*) from public.journal_modifications), (select nb_journal from repere_045), '045-5 : aucune donnée écrite (journal inchangé)');
  perform pg_temp.egal((select count(*)::int from pg_class where oid = v_vue and 'security_invoker=true' = any (reloptions)), 1, '045-5 : security_invoker redit');
end $$;
-- 039-8 : après la migration rejouée, aucun écart dans chaque espace.
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/039-apres.sql
select pg_temp.entrer('espace-b', 'migration');
\ir ../scripts/039-apres.sql
select pg_temp.entrer('espace-c', 'migration');
\ir ../scripts/039-apres.sql
-- 039-8 : un écart est refusé (une ligne retirée de la photo de espace-a : la vue a une ligne « en trop ») ; le message d'erreur ci-dessous est attendu.
select pg_temp.entrer('espace-a', 'migration');
delete from avant_039_lignes where ctid = (select ctid from avant_039_lignes where espace = 'espace-a' limit 1);
\set ON_ERROR_STOP 0
\ir ../scripts/039-apres.sql
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '039 : résultat différent, espace espace-a : v_td_prix_lignes (en trop 1, en moins 0)%') as ecart_refuse \gset
\if :ecart_refuse
\else
do $$ begin raise exception '039-8 : un écart aurait dû être refusé par 039-apres.sql'; end $$;
\endif
-- 039-8 et 045-8 : retours arrière, dans l'ordre 045-revenir puis 039-revenir (relecture Fable B1).
create temp table def_045 as select pg_get_viewdef('public.v_td_prix_lignes'::regclass) as lignes, pg_get_viewdef('public.v_td_prix_evolution'::regclass) as evolution;
-- 045-8 : 039-revenir REFUSE tant que 045 est installée (sinon la jointure lente reviendrait sans le dire) ; rien n'est changé.
\set ON_ERROR_STOP 0
\ir ../scripts/039-revenir.sql
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '039-revenir : la migration 045 est installée%') as revenir_refuse \gset
\if :revenir_refuse
\else
do $$ begin raise exception '045-8 : 039-revenir.sql aurait dû refuser (045 installée)'; end $$;
\endif
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_td_prix_lignes'::regclass), (select lignes from def_045), '045-8 : 039-revenir refusé, v_td_prix_lignes inchangée');
  perform pg_temp.egal(pg_get_viewdef('public.v_td_prix_evolution'::regclass), (select evolution from def_045), '045-8 : 039-revenir refusé, v_td_prix_evolution inchangée');
end $$;
-- 045-8 : 045-revenir remet le texte de 039 (même texte que la référence « 039 », mêmes lignes) ; v_td_prix_evolution n'est pas touchée.
\ir ../scripts/045-revenir.sql
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_td_prix_lignes'::regclass), pg_get_viewdef('pg_temp.prix_lignes_039'::regclass),
                       '045-8 : 045-revenir.sql remet le texte de 039 (v_td_prix_lignes)');
  perform pg_temp.egal(pg_get_viewdef('public.v_td_prix_evolution'::regclass), (select evolution from def_045), '045-8 : 045-revenir.sql ne touche pas v_td_prix_evolution');
  perform pg_temp.egal((select count(*)::int from pg_class where oid = 'public.v_td_prix_lignes'::regclass and 'security_invoker=true' = any (reloptions)), 1,
                       '045-8 : après 045-revenir, security_invoker');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin perform pg_temp.trois_memes('045-8 : après 045-revenir.sql, espace-a'); end $$;
reset role;
-- 039-8 : retour arrière de 039 (045 retirée) : les vues de 006 reviennent (même texte que la référence, mêmes lignes).
\ir ../scripts/039-revenir.sql
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_td_prix_lignes'::regclass), pg_get_viewdef('pg_temp.ancien_prix_lignes'::regclass),
                       '039-8 : 039-revenir.sql remet le texte de 006 (v_td_prix_lignes)');
  perform pg_temp.egal(position('jours j1' in pg_get_viewdef('public.v_td_prix_evolution'::regclass)) > 0, true,
                       '039-8 : 039-revenir.sql remet le texte de 006 (v_td_prix_evolution)');
end $$;
-- 045-8 : 045-revenir refuse quand 039 n'est pas installée (il remettrait 039 sans le dire) ; rien n'est changé.
\set ON_ERROR_STOP 0
\ir ../scripts/045-revenir.sql
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '045-revenir : la migration 039 n''est pas installée%') as revenir45_refuse \gset
\if :revenir45_refuse
\else
do $$ begin raise exception '045-8 : 045-revenir.sql aurait dû refuser (039 absente)'; end $$;
\endif
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_td_prix_lignes'::regclass), pg_get_viewdef('pg_temp.ancien_prix_lignes'::regclass),
                       '045-8 : 045-revenir refusé, le texte de 006 reste');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin perform pg_temp.trois_memes('039-8 : après 039-revenir.sql, espace-a'); end $$;
select pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
do $$ begin perform pg_temp.trois_memes('039-8 : après 039-revenir.sql, espace-b'); end $$;
-- 039-8 et 045-8 : 039 puis 045 rejouées (tout rejeu va jusqu'à la DERNIÈRE) pour finir dans l'état voulu (même texte qu'avant les retours arrière).
reset role;
\ir ../migrations/039_vues_prix_rapides.sql
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_td_prix_lignes'::regclass), pg_get_viewdef('pg_temp.prix_lignes_039'::regclass), '039-8 : 039 rejouée (v_td_prix_lignes)');
  perform pg_temp.egal(pg_get_viewdef('public.v_td_prix_evolution'::regclass), (select evolution from def_045), '039-8 : 039 rejouée (v_td_prix_evolution)');
end $$;
\ir ../migrations/045_prix_lignes_rapprochements_rapides.sql
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_td_prix_lignes'::regclass), (select lignes from def_045), '045-8 : 045 rejouée (v_td_prix_lignes)');
  perform pg_temp.egal(pg_get_viewdef('public.v_td_prix_lignes'::regclass), (select lignes from def_depart), '045-8 : 045 rejouée, même texte qu''au départ');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.trois_memes('045-8 : 039 puis 045 rejouées, espace-a');
  perform pg_temp.memes('public.v_td_prix_lignes', 'pg_temp.prix_lignes_039', '045-8 : 039 puis 045 rejouées, espace-a, face à 039');
end $$;
reset role;
