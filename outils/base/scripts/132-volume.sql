-- 132-volume.sql : la MESURE DE VITESSE des vues de hausse sur un jeu de taille réaliste (pas une migration, pas dans la coche des tests). À jouer À LA MAIN sur une base JETABLE :
--   psql -X -v ON_ERROR_STOP=1 -d <base dont le nom commence par « plan » ou contient « essai »> -f outils/base/scripts/132-volume.sql
-- Il charge, EN VRAI (rien n'est annulé : base jetable), l'espace « espace-volume » : 15 fournisseurs, 500 factures chacun (7 500 factures, 6 lignes : 45 000 lignes de facture), environ 750 articles,
-- puis un tiers des articles rapprochés. Il écrit seulement dans l'espace « espace-volume ». Les mesures se font ensuite à la main : sous le rôle `porte` (set role porte), après avoir posé app.espace_id = 'espace-volume' et app.utilisateur, `explain (analyze, costs off) select count(*) from public.<vue>` puis huit psql en parallèle sur chaque vue (v_hausses_avant, v_hausses_passage, v_hausses_etat, v_hausses_a_traiter, v_negociations). Objectif : moins de 500 ms par vue.
\set ON_ERROR_STOP on
do $$
begin
  if current_database() !~ '(essai|^plan)' then raise exception 'Refusé : la base % n''est pas une base d''essai jetable.', current_database(); end if;
end $$;
\ir ../tests/aides.inc
select pg_temp.regler_periode('espace-volume', 24);
set lock_timeout = '20s';
select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
grant select on jour to public;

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
create or replace function pg_temp.lot(s int, p_de int, p_a int, p_graine float8) returns void language plpgsql as $$
declare v_qui text := 'volume@exemple.test'; v_qid uuid := gen_random_uuid(); v_j date := (select j from jour);
  n int; k int; v_s text; v_ag uuid; v_four uuid; v_nom text; v_l jsonb; a int; v_f uuid; v_ch uuid;
begin
  perform setseed(p_graine);
  select id into v_ch from public.chantiers limit 1;
  if v_ch is null then v_ch := public.creer_chantier('Chantier banc VOL', null, 'Client banc', 'Adresse', 1000, 'en_cours', null, null, v_qui); end if;
  v_s := pg_temp.siren('74200' || lpad(s::text, 2, '0'));
  v_nom := 'Fournisseur banc VOL ' || s;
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
grant execute on function pg_temp.facture(text, text, text, date, jsonb, text), pg_temp.ligne(text, text, numeric, numeric, text), pg_temp.siret(text, text), pg_temp.lot(int, int, int, float8) to public;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;
set role porte;
select pg_temp.entrer('espace-volume', 'volume@exemple.test');
select stmt from (
  select s, k, x.o, x.stmt
    from generate_series(1, 15) s cross join generate_series(0, 19) k
    cross join lateral (values (1, format('select pg_temp.lot(%s, %s, %s, %s)', s, 25 * k + 1, 25 * k + 25, round((0.01 * s + 0.002 * k)::numeric, 3))),
                               (2, 'reset role'), (3, 'analyze'), (4, 'set role porte')) x(o, stmt)
) q order by s, k, o
\gexec
do $$
declare v_qui text := 'volume@exemple.test'; r record; v_ref uuid;
begin
  perform setseed(0.5);
  for r in select af.id, af.designation from public.articles_fournisseur af where af.reference is not null and random() < 0.33 order by af.id loop
    v_ref := public.creer_article_reference('Interne ' || r.designation || ' ' || left(r.id::text, 4), 'sac', v_qui);
    perform public.valider_rapprochement(r.id, v_ref, 1, v_qui);
  end loop;
end $$;
reset role;
analyze;
select (select count(*) from public.lignes_facture) as lignes_facture, (select count(*) from public.articles_fournisseur) as articles, (select count(*) from public.factures) as factures;
