-- Le banc de 165 : un jeu INVENTÉ et reproductible, partagé par tests/165_vitesse_negociation.sql (petit) et scripts/165-volume.sql (grand). Après aides.inc.
-- siret(siren) : un SIRET inventé dont la clé de contrôle est bonne ; facture(…) : une facture « à valider » écrite par n8n (rôle robot_reflets).
create or replace function pg_temp.siret(p_siren text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
create or replace function pg_temp.facture(p_nom text, p_siren text, p_num text, p_date date, p_lignes jsonb, p_type text, p_mots int default 0) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_m numeric;
begin
  select coalesce(sum((x ->> 'montant_ht')::numeric), 0) into v_m from jsonb_array_elements(p_lignes) x;
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (p_nom, p_num, p_date, v_m, 0, v_m, p_type, jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', p_siren), 'mots',
          (select jsonb_agg(jsonb_build_object('t', md5(random()::text), 'x', round(random()::numeric, 4), 'y', round(random()::numeric, 4))) from generate_series(1, p_mots))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
-- lot(fournisseur, factures, lignes par facture, articles, mots lus) : tirage reproductible (setseed). Peu d'articles très achetés (loi cubique), deux unités, des articles sans référence,
-- des avoirs, des factures en attente, rejetées, à une date future, des numéros corrigés (dont des doublons possibles) et des quantités corrigées.
create or replace function pg_temp.lot(s int, p_nb int, p_lignes int, p_articles int, p_mots int default 0, p_nom text default null) returns void language plpgsql as $$
declare v_qui text := current_setting('app.utilisateur'); v_s text := pg_temp.siren('74210' || lpad(s::text, 2, '0')); v_nom text := coalesce(p_nom, 'Fournisseur banc VN ' || s); v_ag uuid; v_ch uuid;
  n int; k int; a int; q int; v_l jsonb; v_f uuid; r float8; v_j date := (now() at time zone 'Europe/Paris')::date;
begin
  perform setseed(0.01 * s);
  select id into v_ch from public.chantiers limit 1;
  if v_ch is null then v_ch := public.creer_chantier('Chantier banc VN', null, 'Client', 'Adresse', 1000, 'en_cours', null, null, v_qui); end if;
  select x.agence_id into v_ag from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, v_nom, 'Agence ' || s, 'Ville', v_qui) x;
  for n in 1..p_nb loop
    v_l := '[]';
    for k in 1..p_lignes loop
      a := 1 + floor(power(random(), 3) * p_articles)::int;
      q := 1 + floor(random() * 9)::int;
      -- Un article sur trois ne bouge pas ; les autres montent par marches, avec un petit bruit pour la moitié. « a % 5 = 4 » : souvent sans référence (pont automatique).
      v_l := v_l || jsonb_build_object('reference_fournisseur', case when a % 5 = 4 and random() < 0.6 then null else 'REF-' || s || '-' || a end, 'designation', 'Produit ' || s || ' numero ' || a, 'quantite', q,
        'unite', case when random() < 0.05 then 'palette' else 'sac' end, 'prix_unitaire_ht', 100, 'montant_ht', round((q * (100 + (n * 8 / p_nb) * (a % 3) + case when a % 2 = 1 then random() else 0 end))::numeric, 2), 'taux_tva', 20);
    end loop;
    v_f := pg_temp.facture(v_nom, v_s, 'V-' || s || '-' || n, case when n % 23 = 0 then v_j + 5 else v_j - ((p_nb - n) * 540) / p_nb end, v_l, case when random() < 0.05 then 'avoir' else 'facture' end, p_mots);
    if random() < 0.4 then perform public.corriger_champ(v_f, 'numero', 'V-' || s || '-' || n || 'C'); end if;
    if random() < 0.12 and n > 3 then perform public.corriger_champ(v_f, 'numero', 'V-' || s || '-' || (n - 2)); end if;
    r := random();
    if r < 0.6 then
      update public.factures set statut = 'acceptee', etablissement_id = v_ag, chantier_id = v_ch, decide_par = v_qui, decide_par_id = gen_random_uuid() where id = v_f;
    elsif r < 0.72 then
      update public.factures set statut = 'refusee', motif_refus = 'inventé', decide_par = v_qui, decide_par_id = gen_random_uuid() where id = v_f;
    end if;
  end loop;
end $$;
-- rapprocher() : un article sur deux dans un groupe validé, avec un coefficient 1, 0,0003 ou 0,0005 (très petit : des hausses passent alors sous le centime, le seuil de 132). negocier(n) : au plus n négociations ouvertes avec la proposition ; rend leur nombre.
create or replace function pg_temp.rapprocher() returns void language plpgsql as $$
declare r record; v_ref uuid;
begin
  for r in select a.id, row_number() over (order by a.designation, a.reference, a.unite) as n from public.articles_fournisseur a where a.reference is not null loop
    if r.n % 2 = 0 then
      if r.n % 4 = 0 or v_ref is null then v_ref := public.creer_article_reference('Groupe ' || r.n, 'sac', current_setting('app.utilisateur'), null); end if;
      perform public.valider_rapprochement(r.id, v_ref, (array[1, 0.0003, 0.0005])[1 + r.n % 3], current_setting('app.utilisateur'), null);
    end if;
  end loop;
end $$;
create or replace function pg_temp.negocier(p_max int) returns int language plpgsql as $$
declare r record; s jsonb; n int := 0;
begin
  for r in select e.article_fournisseur_id as a, e.date_dernier as d, e.prix_dernier as p from public.v_hausses_etat e where e.en_hausse order by e.nb_dates desc, 1 loop
    s := public.suggerer_negociation(r.a);
    continue when s ->> 'cas' <> 'proposition';
    perform public.ouvrir_negociation(r.a, r.d, r.p, null, null, (s ->> 'facture_id')::uuid, (s ->> 'date_reference')::date, null, null, current_setting('app.utilisateur'));
    n := n + 1;
    exit when n >= p_max;
  end loop;
  return n;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;
