-- 132 : LA HAUSSE RESTE VISIBLE TANT QU'ELLE N'EST PAS DÉCIDÉE (migration 132, décision de Jérôme du 20/12/2026). Données INVENTÉES (espaces espace-a, espace-b ; e-mails @exemple.test).
-- La règle : au moins 2 dates de prix ET le prix du dernier jour STRICTEMENT supérieur au « prix d'avant » = le prix du dernier jour d'achat dont le prix DIFFÈRE du dernier prix (aussi peu que ce soit).
-- Z-1 : table de vérité (une seule date, prix égaux, 10 -> 12 -> 12 qui RESTE en hausse, 10 -> 12 -> 12 -> 12 -> 12, 10 -> 12 -> 11 -> 11, 10 -> 12 -> 10 -> 12, un centime, 0,03 %, zigzags, même jour à deux prix,
--       baisse, vieux prix hors fenêtre, arrondi, gros montant) : en_hausse, prix_avant, date_avant, date_passage (le PREMIER jour au prix d'aujourd'hui), nb_dates.
-- Z-2 : v_hausses_passage, v_hausses_avant et v_hausses_etat disent la même chose pour tous les articles ; v_hausses_a_traiter et v_hausses_cartes suivent (a_traiter implique en_hausse).
-- Z-3 : decider_hausse ; une hausse non décidée reste « à traiter » après un 2e achat au même prix ; une hausse décidée n'est plus « à traiter » ; décision sur un article qui n'est plus en hausse : lisible, jamais à traiter.
-- Z-4 : droits et options de v_hausses_passage et v_hausses_avant (security_invoker, les trois rôles, jamais public) ; isolement entre espaces ; performance (moins d'une seconde).
-- Z-5 : le retour arrière remet la règle de 131 (10 -> 12 -> 12 n'est plus en hausse, prix d'avant = achat précédent) et retire v_hausses_passage ; 132 rejouée remet tout, deux fois de suite sans rien changer.
\ir aides.inc
-- 173 (prix de référence = prix négocié, sinon prix au 1er janvier) change la règle que ce fichier prouve : 173-revenir d'abord, comme 131 dans le test 45. La règle neuve est prouvée par le test 173.
\ir ../scripts/173-revenir.sql
set lock_timeout = '20s';
set statement_timeout = '180s';

select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
create temp table p132 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p132 to public;

-- ------------------------------------------------------------------ Les aides (recopiées du test 49, avec le type de document et les factures « à valider »)
create or replace function pg_temp.facture(p_four_nom text, p_siren text, p_num text, p_date date, p_lignes jsonb, p_type text default 'facture')
returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_m numeric;
begin
  select coalesce(sum((x ->> 'montant_ht')::numeric), 0) into v_m from jsonb_array_elements(p_lignes) x;
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (p_four_nom, p_num, p_date, v_m, 0, v_m, p_type, jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', p_siren)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
-- relire(facture, lignes) : le robot relit les lignes d'une facture « à valider » (les anciennes sont archivées, les nouvelles ont de NOUVEAUX identifiants).
create or replace function pg_temp.relire(p_facture uuid, p_lignes jsonb) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur');
begin
  perform pg_temp.robot('n8n');
  perform public.remplacer_lignes_facture(p_facture, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
end $$;
create or replace function pg_temp.ligne(p_ref text, p_des text, p_q numeric, p_m numeric) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', p_q, 'unite', 'palette',
                            'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
$$;
create or replace function pg_temp.siret(p_siren text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p132 where nom = p $$;
create or replace function pg_temp.four(p_espace text, p_cle text, p_nom text, p_siren text) returns void language plpgsql as $$
declare v_s text := pg_temp.siren(p_siren); v_ag uuid; v_fo uuid;
begin
  select x.agence_id, x.entreprise_id into v_ag, v_fo
    from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, p_nom, 'Agence ' || p_cle, 'Ville', current_setting('app.utilisateur')) x;
  insert into p132 values (p_espace || '/AG_' || p_cle, v_ag, null), (p_espace || '/FO_' || p_cle, v_fo, v_s), (p_espace || '/NOM_' || p_cle, null, p_nom);
end $$;
-- attente(espace, fournisseur, numéro, date, lignes, type, sans SIREN) : une facture « à valider » ; son identifiant est gardé sous « espace/numéro ».
create or replace function pg_temp.attente(p_espace text, p_cle text, p_num text, p_date date, p_lignes jsonb, p_type text default 'facture', p_sans_siren boolean default false)
returns uuid language plpgsql as $$
declare f uuid;
begin
  f := pg_temp.facture((select txt from p132 where nom = p_espace || '/NOM_' || p_cle),
                       case when p_sans_siren then null else (select txt from p132 where nom = p_espace || '/FO_' || p_cle) end, p_num, p_date, p_lignes, p_type);
  insert into p132 values (p_espace || '/' || p_num, f, null);
  return f;
end $$;
-- accepter(espace, fournisseur, facture) : l'acceptation de la facture (agence et chantier), comme l'écran.
create or replace function pg_temp.accepter(p_espace text, p_cle text, p_facture uuid) returns void language plpgsql as $$
begin
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id(p_espace || '/AG_' || p_cle), chantier_id = pg_temp.id(p_espace || '/CH'),
         decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = p_facture;
end $$;
create or replace function pg_temp.achat(p_espace text, p_cle text, p_num text, p_date date, p_lignes jsonb) returns uuid language plpgsql as $$
declare f uuid;
begin
  f := pg_temp.attente(p_espace, p_cle, p_num, p_date, p_lignes);
  perform pg_temp.accepter(p_espace, p_cle, f);
  return f;
end $$;
create or replace function pg_temp.art(p_espace text, p_cle text, p_ref text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select a.id into v from public.articles_fournisseur a where a.fournisseur_id = pg_temp.id(p_espace || '/FO_' || p_cle) and a.reference = p_ref;
  if v is null then raise exception 'article % introuvable', p_ref; end if;
  insert into p132 values (p_espace || '/' || p_ref, v, null);
  return v;
end $$;
create or replace function pg_temp.chantier(p_espace text) returns void language plpgsql as $$
begin
  insert into p132 values (p_espace || '/CH', public.creer_chantier('Chantier ' || p_espace, null, 'Client ' || p_espace, 'Adresse', 1000, 'en_cours', null, null,
                                                                   current_setting('app.utilisateur')), null);
end $$;
-- deux(espace, fournisseur, référence, désignation, q1, montant1, jours1, q2, montant2, jours2) : deux achats acceptés d'un article (le 2e est le dernier prix).
create or replace function pg_temp.deux(p_e text, p_cle text, p_ref text, p_des text, q1 numeric, m1 numeric, j1 int, q2 numeric, m2 numeric, j2 int)
returns void language plpgsql as $$
declare v_j date := (select j from jour);
begin
  perform pg_temp.achat(p_e, p_cle, 'ACH-' || p_ref || '-1', v_j - j1, jsonb_build_array(pg_temp.ligne(p_ref, p_des, q1, m1)));
  if q2 is not null then perform pg_temp.achat(p_e, p_cle, 'ACH-' || p_ref || '-2', v_j - j2, jsonb_build_array(pg_temp.ligne(p_ref, p_des, q2, m2))); end if;
  perform pg_temp.art(p_e, p_cle, p_ref);
end $$;
-- decider(espace/référence, décision) : decider_hausse avec le prix vu dans v_hausses_etat (comme l'écran) ; rend l'identifiant de la décision.
create or replace function pg_temp.decider(p text, p_decision text) returns uuid language plpgsql as $$
declare v_d date; v_p numeric;
begin
  select e.date_dernier, e.prix_dernier into v_d, v_p from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id(p);
  return public.decider_hausse(pg_temp.id(p), p_decision, v_d, v_p, current_setting('app.utilisateur'));
end $$;
create or replace function pg_temp.dec(p text) returns uuid language sql as $$
  select d.id from public.decisions_hausses d where d.article_fournisseur_id = pg_temp.id(p) and d.archive_le is null
$$;
create or replace function pg_temp.a_traiter(p text) returns boolean language sql as $$
  select e.a_traiter from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id(p)
$$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Les jeux
-- cas : référence, jours avant aujourd'hui (du plus ancien au plus récent), prix unitaires (quantité 10 à chaque achat), en hausse attendu, prix d'avant attendu (null = aucun),
-- jour du dernier achat au prix d'avant (jours avant aujourd'hui), jour du PREMIER achat au prix d'aujourd'hui (le passage), nombre de dates
create temp table cas (ref text primary key, jours int[], prix numeric[], en_hausse boolean, avant numeric, jour_avant int, jour_passage int, nb_dates int);
insert into cas values
  ('UNE-DATE',   array[20],               array[100],            false, null, null, null, 1),
  ('EGAL',       array[100, 20],          array[100, 100],       false, null, null, null, 2),
  ('TROIS-EGAUX',array[300, 100, 20],     array[100, 100, 100],  false, null, null, null, 3),
  ('CENTIME',    array[100, 20],          array[100.00, 100.01], true,  100,  100,  20,  2),
  ('PETITE',     array[100, 20],          array[1000, 1000.30],  true,  1000, 100,  20,  2),
  ('HAUSSE',     array[100, 20],          array[100, 110],       true,  100,  100,  20,  2),
  ('BAISSE',     array[100, 20],          array[120, 100],       false, 120,  100,  20,  2),
  ('ZIGZAG-BAS', array[300, 100, 20],     array[10, 12, 11],     false, 12,   100,  20,  3),
  ('ZIGZAG-HAUT',array[300, 100, 20],     array[12, 10, 11],     true,  10,   100,  20,  3),
  ('PREMIER-BAS',array[300, 100, 20],     array[10, 10, 10.5],   true,  10,   100,  20,  3),
  ('VIEUX',      array[900, 100],         array[90, 100],        false, null, null, null, 1),
  ('VIEUX-3',    array[900, 300, 20],     array[90, 100, 110],   true,  100,  300,  20,  2),
  -- 132 : la hausse PERSISTE : 10 -> 12 -> 12 (le prix augmente pendant l'été, personne ne regarde, puis un 2e achat au nouveau prix) reste en hausse, le passage est le PREMIER achat à 12.
  ('PERSISTE',   array[300, 200, 100],    array[10, 12, 12],     true,  10,   300,  200, 3),
  ('PERSISTE-4', array[400, 300, 200, 100, 20], array[10, 12, 12, 12, 12], true, 10, 400, 300, 5),
  ('DEUX-A-11',  array[300, 200, 100, 20],array[10, 12, 11, 11], false, 12,   200,  100, 4),
  ('RETOUR',     array[300, 200, 100, 20],array[10, 12, 10, 12], true,  10,   100,  20,  4);
grant select on cas to public;
select pg_temp.regler_periode('espace-a', 24);
set role porte;
do $$
declare e text := 'espace-a'; c record; i int; v_j date := (select j from jour);
begin
  perform pg_temp.entrer(e, 'achats-marqa@exemple.test');
  perform pg_temp.chantier(e);
  perform pg_temp.four(e, 'A', 'Fournisseur de test A', '7660011');
  for c in select * from cas order by ref loop
    for i in 1..array_length(c.jours, 1) loop
      perform pg_temp.achat(e, 'A', 'ACH-' || c.ref || '-' || i, v_j - c.jours[i], jsonb_build_array(
        jsonb_build_object('reference_fournisseur', c.ref, 'designation', 'Article ' || c.ref, 'quantite', 10, 'unite', 'palette', 'prix_unitaire_ht', c.prix[i],
                           'montant_ht', c.prix[i] * 10, 'taux_tva', 20)));
    end loop;
    perform pg_temp.art(e, 'A', c.ref);
  end loop;
  -- MEME-JOUR : deux achats le MÊME jour (100 puis 120, mêmes quantités : le prix du jour est 110) après un achat à 105 : le dernier jour (110) dépasse celui d'avant (105) ;
  -- ce n'est pas « deux dates » pour le jour double.
  perform pg_temp.achat(e, 'A', 'ACH-MEME-1', v_j - 100, jsonb_build_array(pg_temp.ligne('MEME-JOUR', 'Article MEME-JOUR', 10, 1050)));
  perform pg_temp.achat(e, 'A', 'ACH-MEME-2', v_j - 20, jsonb_build_array(pg_temp.ligne('MEME-JOUR', 'Article MEME-JOUR', 10, 1000)));
  perform pg_temp.achat(e, 'A', 'ACH-MEME-3', v_j - 20, jsonb_build_array(pg_temp.ligne('MEME-JOUR', 'Article MEME-JOUR', 10, 1200)));
  perform pg_temp.art(e, 'A', 'MEME-JOUR');
  -- MEME-JOUR-BAS : même jour à 100 et 110 (prix du jour 105) après un achat à 105 : prix égaux, pas de hausse.
  perform pg_temp.achat(e, 'A', 'ACH-MB-1', v_j - 100, jsonb_build_array(pg_temp.ligne('MEME-BAS', 'Article MEME-BAS', 10, 1050)));
  perform pg_temp.achat(e, 'A', 'ACH-MB-2', v_j - 20, jsonb_build_array(pg_temp.ligne('MEME-BAS', 'Article MEME-BAS', 10, 1000)));
  perform pg_temp.achat(e, 'A', 'ACH-MB-3', v_j - 20, jsonb_build_array(pg_temp.ligne('MEME-BAS', 'Article MEME-BAS', 10, 1100)));
  perform pg_temp.art(e, 'A', 'MEME-BAS');
  -- TOLÉRANCE D'ARRONDI (décision de la session du 19/12/2026) : l'écart de prix × la quantité du dernier jour doit valoir au moins 0,01 €.
  -- ARRONDI : 7 u = 10,00 € (1,4286 € l'unité) puis 3 u = 4,29 € (1,43 €) : 0,004 € d'écart au total, bruit d'arrondi du fournisseur, PAS une hausse.
  perform pg_temp.achat(e, 'A', 'ACH-ARR-1', v_j - 100, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'ARRONDI', 'designation', 'Article ARRONDI', 'quantite', 7, 'unite', 'palette',
                        'prix_unitaire_ht', 1.4286, 'montant_ht', 10.00, 'taux_tva', 20)));
  perform pg_temp.achat(e, 'A', 'ACH-ARR-2', v_j - 20, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'ARRONDI', 'designation', 'Article ARRONDI', 'quantite', 3, 'unite', 'palette',
                        'prix_unitaire_ht', 1.43, 'montant_ht', 4.29, 'taux_tva', 20)));
  perform pg_temp.art(e, 'A', 'ARRONDI');
  -- ARRONDI-3 : 1,00 (10 u) puis 7 u = 10,00 € (1,4286) puis 3 u = 4,29 € (1,43) : le 2e jour ne DIFFÈRE PAS du dernier (bruit d'arrondi) : le prix d'avant reste 1,00, le passage est le 2e jour, en hausse.
  perform pg_temp.achat(e, 'A', 'ACH-ARR3-1', v_j - 300, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'ARRONDI-3', 'designation', 'Article ARRONDI-3', 'quantite', 10, 'unite', 'palette',
                        'prix_unitaire_ht', 1.00, 'montant_ht', 10.00, 'taux_tva', 20)));
  perform pg_temp.achat(e, 'A', 'ACH-ARR3-2', v_j - 100, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'ARRONDI-3', 'designation', 'Article ARRONDI-3', 'quantite', 7, 'unite', 'palette',
                        'prix_unitaire_ht', 1.4286, 'montant_ht', 10.00, 'taux_tva', 20)));
  perform pg_temp.achat(e, 'A', 'ACH-ARR3-3', v_j - 20, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'ARRONDI-3', 'designation', 'Article ARRONDI-3', 'quantite', 3, 'unite', 'palette',
                        'prix_unitaire_ht', 1.43, 'montant_ht', 4.29, 'taux_tva', 20)));
  perform pg_temp.art(e, 'A', 'ARRONDI-3');
  -- ARRONDI-INV : le sens inverse : 1,00 puis 1,43 (3 u = 4,29 €) puis 1,428571 (7 u = 10,00 €) : le 2e jour ne diffère pas du dernier : avant 1,00, passage au 2e jour, reste en hausse.
  perform pg_temp.achat(e, 'A', 'ACH-ARRI-1', v_j - 300, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'ARRONDI-INV', 'designation', 'Article ARRONDI-INV', 'quantite', 10, 'unite', 'palette',
                        'prix_unitaire_ht', 1.00, 'montant_ht', 10.00, 'taux_tva', 20)));
  perform pg_temp.achat(e, 'A', 'ACH-ARRI-2', v_j - 100, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'ARRONDI-INV', 'designation', 'Article ARRONDI-INV', 'quantite', 3, 'unite', 'palette',
                        'prix_unitaire_ht', 1.43, 'montant_ht', 4.29, 'taux_tva', 20)));
  perform pg_temp.achat(e, 'A', 'ACH-ARRI-3', v_j - 20, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'ARRONDI-INV', 'designation', 'Article ARRONDI-INV', 'quantite', 7, 'unite', 'palette',
                        'prix_unitaire_ht', 1.428571, 'montant_ht', 10.00, 'taux_tva', 20)));
  perform pg_temp.art(e, 'A', 'ARRONDI-INV');
  -- GROS-MONTANT : +0,03 % sur 1 000 u (30 € de plus au total) : une vraie hausse, même petite : reste signalée.
  perform pg_temp.achat(e, 'A', 'ACH-GROS-1', v_j - 100, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'GROS-MONTANT', 'designation', 'Article GROS', 'quantite', 1000, 'unite', 'palette',
                        'prix_unitaire_ht', 100, 'montant_ht', 100000, 'taux_tva', 20)));
  perform pg_temp.achat(e, 'A', 'ACH-GROS-2', v_j - 20, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'GROS-MONTANT', 'designation', 'Article GROS', 'quantite', 1000, 'unite', 'palette',
                        'prix_unitaire_ht', 100.03, 'montant_ht', 100030, 'taux_tva', 20)));
  perform pg_temp.art(e, 'A', 'GROS-MONTANT');
  -- RACHAT : 100 puis 110 (en hausse), à négocier, prix OBTENU 105 ; puis un rachat à 111 le jour même (voir Z-3 bis).
  perform pg_temp.achat(e, 'A', 'ACH-RACH-1', v_j - 100, jsonb_build_array(pg_temp.ligne('RACHAT', 'Article RACHAT', 10, 1000)));
  perform pg_temp.achat(e, 'A', 'ACH-RACH-2', v_j - 20, jsonb_build_array(pg_temp.ligne('RACHAT', 'Article RACHAT', 10, 1100)));
  perform pg_temp.art(e, 'A', 'RACHAT');
end $$;
reset role;

-- ------------------------------------------------------------------ Z-1 : la table de vérité
create or replace function pg_temp.verifier(p_quand text, p_sauf text default '') returns void language plpgsql as $$
declare c record; x record; v_j date := (select j from jour);
begin
  for c in select * from cas where ref <> all (string_to_array(p_sauf, ',')) order by ref loop
    select * into x from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/' || c.ref);
    perform pg_temp.egal(x.en_hausse, c.en_hausse, p_quand || ' ' || c.ref || ' : en hausse');
    perform pg_temp.egal(x.nb_dates, c.nb_dates, p_quand || ' ' || c.ref || ' : nombre de dates');
  end loop;
end $$;
grant execute on function pg_temp.verifier(text, text) to public;
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$
declare c record; x record; a record; v_j date := (select j from jour); v_n int;
begin
  perform pg_temp.verifier('Z-1');
  for c in select * from cas order by ref loop
    select * into a from public.v_hausses_passage v where v.article_fournisseur_id = pg_temp.id('espace-a/' || c.ref);
    perform pg_temp.egal(a.prix_avant is not distinct from c.avant, true, 'Z-1 ' || c.ref || ' : prix d''avant (' || coalesce(a.prix_avant::text, 'vide') || ')');
    perform pg_temp.egal(a.date_avant is null, c.avant is null, 'Z-1 ' || c.ref || ' : date d''avant ' || case when c.avant is null then 'vide' else 'posée' end);
    perform pg_temp.egal(a.date_passage is null, c.avant is null, 'Z-1 ' || c.ref || ' : date du passage ' || case when c.avant is null then 'vide' else 'posée' end);
    if c.avant is not null then
      perform pg_temp.egal(a.date_avant, v_j - c.jour_avant, 'Z-1 ' || c.ref || ' : date d''avant = dernier achat au prix d''avant');
      perform pg_temp.egal(a.date_passage, v_j - c.jour_passage, 'Z-1 ' || c.ref || ' : date du passage = PREMIER achat au prix d''aujourd''hui');
    end if;
    perform pg_temp.egal(a.nb_dates, c.nb_dates, 'Z-1 ' || c.ref || ' : v_hausses_passage, même nombre de dates');
    -- v_hausses_avant (mêmes 4 colonnes qu''en 131) dit exactement la même chose que v_hausses_passage.
    perform pg_temp.egal((select row(v.nb_dates, v.date_avant, v.prix_avant)::text from public.v_hausses_avant v where v.article_fournisseur_id = pg_temp.id('espace-a/' || c.ref)),
                         row(a.nb_dates, a.date_avant, a.prix_avant)::text, 'Z-1 ' || c.ref || ' : v_hausses_avant = v_hausses_passage');
  end loop;
  -- MEME-JOUR : deux dates (le jour double compte pour un), prix du dernier jour 110 contre 105 ; MEME-BAS : prix du dernier jour 105 contre 105.
  select * into x from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/MEME-JOUR');
  perform pg_temp.egal(x.nb_dates, 2, 'Z-1 MEME-JOUR : deux dates (le jour double compte pour un)');
  perform pg_temp.egal(x.en_hausse, true, 'Z-1 MEME-JOUR : 110 (moyenne du jour) contre 105 : en hausse');
  perform pg_temp.egal((select v.prix_avant from public.v_hausses_avant v where v.article_fournisseur_id = pg_temp.id('espace-a/MEME-JOUR')), 105::numeric, 'Z-1 MEME-JOUR : prix d''avant 105');
  perform pg_temp.egal((select e.en_hausse from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/MEME-BAS')), false, 'Z-1 MEME-BAS : 105 contre 105 : pas en hausse');
  perform pg_temp.egal((select v.prix_avant from public.v_hausses_passage v where v.article_fournisseur_id = pg_temp.id('espace-a/MEME-BAS')), null::numeric, 'Z-1 MEME-BAS : aucun prix différent du dernier : pas de prix d''avant');
  -- PERSISTE (10 -> 12 -> 12) : la variation premier -> dernier est +20 %, le passage est le premier achat à 12 (il y a 200 jours), jamais le dernier achat.
  perform pg_temp.egal((select e.en_hausse from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/PERSISTE')), true, 'Z-1 PERSISTE : 10 -> 12 -> 12 reste en hausse');
  perform pg_temp.egal((select e.variation_pct from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/PERSISTE')), 20::numeric, 'Z-1 PERSISTE : variation +20 %');
  -- La variation garde son sens (premier -> dernier) : négative pour 12 -> 10 -> 11, ce qui n'empêche pas « en hausse » ; nulle pour 10 -> 12 -> 11 (+10 %) mais pas en hausse.
  perform pg_temp.egal((select e.variation_pct from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/ZIGZAG-HAUT')), -8.33::numeric, 'Z-1 ZIGZAG-HAUT : variation premier -> dernier = -8,33 %, article pourtant en hausse');
  perform pg_temp.egal((select e.variation_pct from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/ZIGZAG-BAS')), 10::numeric, 'Z-1 ZIGZAG-BAS : variation premier -> dernier = +10 %, article pourtant pas en hausse');
  perform pg_temp.egal((select e.variation_pct from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/CENTIME')), 0.01::numeric, 'Z-1 CENTIME : variation +0,01 %');
  -- Z-2 : v_hausses_passage et v_hausses_etat disent la même chose, pour tous les articles de l'espace.
  select count(*) into v_n from public.v_hausses_etat e join public.v_hausses_passage v using (article_fournisseur_id)
   where e.nb_dates is distinct from v.nb_dates
      or (e.en_hausse and not coalesce(e.nb_dates >= 2 and v.prix_avant > 0 and round(e.prix_dernier, 6) > round(v.prix_avant, 6), false));
  perform pg_temp.egal(v_n, 0, 'Z-2 : un article en hausse a 2 dates et un dernier prix au-dessus du prix d''avant lu dans v_hausses_passage, pour tous les articles');
  -- 132 (relecture B1) : la tolérance d'arrondi s'applique AUSSI au choix du prix d'avant : plus aucun article n'est au-dessus de son prix d'avant sans être en hausse.
  perform pg_temp.egal((select array_agg(e.article_fournisseur_id) from public.v_hausses_etat e join public.v_hausses_passage v using (article_fournisseur_id)
                         where not e.en_hausse and v.prix_avant > 0 and round(e.prix_dernier, 6) > round(v.prix_avant, 6)), null::uuid[], 'Z-2 : aucun article au-dessus de son prix d''avant sans être en hausse (ARRONDI n''a plus de prix d''avant : le bruit d''arrondi ne compte pas comme un changement de prix)');
  perform pg_temp.egal((select e.en_hausse from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/ARRONDI')), false, 'Z-1 ARRONDI : 7 u = 10,00 € puis 3 u = 4,29 € : bruit d''arrondi, pas une hausse');
  -- B1 : le bruit d'arrondi ne fait pas disparaître la hausse (dans les deux sens), ni dans v_hausses_etat ni dans v_hausses_passage.
  perform pg_temp.egal((select e.en_hausse from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/ARRONDI-3')), true, 'B1 ARRONDI-3 : 1,00 puis 1,4286 puis 1,43 : en hausse');
  perform pg_temp.egal((select e.en_hausse from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/ARRONDI-INV')), true, 'B1 ARRONDI-INV : 1,00 puis 1,43 puis 1,428571 : reste en hausse');
  perform pg_temp.egal((select v.prix_avant = 1 and v.date_avant = v_j - 300 and v.date_passage = v_j - 100 from public.v_hausses_passage v where v.article_fournisseur_id = pg_temp.id('espace-a/ARRONDI-3')), true, 'B1 ARRONDI-3 : avant 1,00 (il y a 300 jours), passage au 2e jour');
  perform pg_temp.egal((select v.prix_avant = 1 and v.date_avant = v_j - 300 and v.date_passage = v_j - 100 from public.v_hausses_passage v where v.article_fournisseur_id = pg_temp.id('espace-a/ARRONDI-INV')), true, 'B1 ARRONDI-INV : avant 1,00, passage au 2e jour');
  perform pg_temp.egal((select e.en_hausse from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/GROS-MONTANT')), true, 'Z-1 GROS-MONTANT : +0,03 % sur 1 000 u : reste une hausse');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_etat), (select count(*)::int from public.v_hausses_passage), 'Z-2 : une ligne par article dans les deux vues');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_avant), (select count(*)::int from public.v_hausses_passage), 'Z-2 : une ligne par article dans v_hausses_avant aussi');
  -- Aucun article en hausse n'est « à traiter » sans l'être ; a_traiter implique en_hausse ; sans décision, tout article en hausse est à traiter.
  perform pg_temp.egal((select count(*)::int from public.v_hausses_etat e where e.a_traiter and not e.en_hausse), 0, 'Z-2 : a_traiter implique en_hausse');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_etat e where e.en_hausse and e.decision_id is null and not e.a_traiter), 0, 'Z-2 : un article en hausse sans décision est à traiter');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_etat e where e.en_hausse), 14, 'Z-2 : 14 articles en hausse (ARRONDI-3, ARRONDI-INV, CENTIME, PETITE, HAUSSE, ZIGZAG-HAUT, PREMIER-BAS, VIEUX-3, PERSISTE, PERSISTE-4, RETOUR, MEME-JOUR, GROS-MONTANT, RACHAT)');
end $$;
reset role;

-- ------------------------------------------------------------------ Z-2 bis : le compteur (poids A seulement) et les cartes suivent la même vue
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.v_hausses_a_traiter t join public.v_hausses_etat e using (article_fournisseur_id) where not e.en_hausse or not e.a_traiter), 0,
                       'Z-2 bis : v_hausses_a_traiter ne montre que des articles en hausse à traiter');
end $$;

-- ------------------------------------------------------------------ Z-3 : les décisions
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$
declare v_d uuid; v_n int;
begin
  -- Un centime : « acceptee » passe ; l'article n'est plus à traiter.
  v_d := pg_temp.decider('espace-a/CENTIME', 'acceptee');
  perform pg_temp.egal(v_d is not null, true, 'Z-3 : accepter un centime de hausse est possible');
  perform pg_temp.egal(pg_temp.a_traiter('espace-a/CENTIME'), false, 'Z-3 : après la décision, plus à traiter');
  -- Zigzag descendant (10 -> 12 -> 11) : « acceptee » refusée, « À négocier » passe (060).
  perform pg_temp.doit_echouer(format('select pg_temp.decider(%L, %L)', 'espace-a/ZIGZAG-BAS', 'acceptee'), 'pas_en_hausse');
  perform pg_temp.egal(pg_temp.decider('espace-a/ZIGZAG-BAS', 'a_negocier') is not null, true, 'Z-3 : « À négocier » passe sur un article qui n''est pas en hausse');
  perform pg_temp.egal(pg_temp.a_traiter('espace-a/ZIGZAG-BAS'), false, 'Z-3 : l''article qui n''est pas en hausse n''est jamais à traiter');
  perform pg_temp.egal((select e.decision from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/ZIGZAG-BAS')), 'a_negocier', 'Z-3 : la décision reste lisible');
  -- Le prix remonte après la décision (un centime de plus) : de nouveau à traiter.
  perform pg_temp.achat('espace-a', 'A', 'ACH-CENTIME-3', (select j from jour) - 1, jsonb_build_array(
    jsonb_build_object('reference_fournisseur', 'CENTIME', 'designation', 'Article CENTIME', 'quantite', 10, 'unite', 'palette', 'prix_unitaire_ht', 100.02, 'montant_ht', 1000.2, 'taux_tva', 20)));
  perform pg_temp.egal(pg_temp.a_traiter('espace-a/CENTIME'), true, 'Z-3 : 100,01 accepté puis 100,02 : de nouveau à traiter');
  -- Puis le prix retombe sous le prix d'avant : plus en hausse, la décision reste.
  perform pg_temp.achat('espace-a', 'A', 'ACH-CENTIME-4', (select j from jour), jsonb_build_array(
    jsonb_build_object('reference_fournisseur', 'CENTIME', 'designation', 'Article CENTIME', 'quantite', 10, 'unite', 'palette', 'prix_unitaire_ht', 99, 'montant_ht', 990, 'taux_tva', 20)));
  perform pg_temp.egal((select e.en_hausse from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/CENTIME')), false, 'Z-3 : 100,02 puis 99 : plus en hausse');
  perform pg_temp.egal((select e.decision from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/CENTIME')), 'acceptee', 'Z-3 : la décision acceptée reste');
  perform pg_temp.egal(pg_temp.a_traiter('espace-a/CENTIME'), false, 'Z-3 : plus à traiter');
end $$;
reset role;

-- ------------------------------------------------------------------ Z-3 ter : la hausse PERSISTE tant qu'elle n'est pas décidée (le cas de l'été : 10 -> 12, puis un 2e achat à 12)
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$
declare v_j date := (select j from jour);
begin
  perform pg_temp.egal(pg_temp.a_traiter('espace-a/PERSISTE'), true, 'Z-3 ter : 10 -> 12 -> 12, non décidé : toujours à traiter (la hausse ne disparaît pas)');
  perform pg_temp.egal((select e.decision_id from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/PERSISTE')) is null, true, 'Z-3 ter : sans décision');
  -- Un 3e achat au même prix (12) : toujours en hausse et à traiter.
  perform pg_temp.achat('espace-a', 'A', 'ACH-PERSISTE-4', v_j - 10, jsonb_build_array(pg_temp.ligne('PERSISTE', 'Article PERSISTE', 10, 120)));
  perform pg_temp.egal((select e.en_hausse from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/PERSISTE')), true, 'Z-3 ter : 10 -> 12 -> 12 -> 12 : en hausse');
  perform pg_temp.egal(pg_temp.a_traiter('espace-a/PERSISTE'), true, 'Z-3 ter : 3 achats à 12, non décidé : à traiter');
  perform pg_temp.egal((select p.date_passage from public.v_hausses_passage p where p.article_fournisseur_id = pg_temp.id('espace-a/PERSISTE')), v_j - 200, 'Z-3 ter : le passage reste le PREMIER achat à 12');
  -- Une fois décidée (acceptée), plus à traiter ; un nouvel achat au même prix ne la rouvre pas ; elle reste « en hausse » (lisible) avec sa décision.
  perform pg_temp.egal(pg_temp.decider('espace-a/PERSISTE', 'acceptee') is not null, true, 'Z-3 ter : accepter la hausse persistante');
  perform pg_temp.egal(pg_temp.a_traiter('espace-a/PERSISTE'), false, 'Z-3 ter : acceptée : plus à traiter');
  perform pg_temp.achat('espace-a', 'A', 'ACH-PERSISTE-5', v_j - 5, jsonb_build_array(pg_temp.ligne('PERSISTE', 'Article PERSISTE', 10, 120)));
  perform pg_temp.egal(pg_temp.a_traiter('espace-a/PERSISTE'), false, 'Z-3 ter : 12 -> 12 après la décision : toujours pas à traiter (comportement de 131)');
  perform pg_temp.egal((select e.decision from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/PERSISTE')), 'acceptee', 'Z-3 ter : la décision reste');
  -- PERSISTE-4 (10 -> 12 x4), non décidé : toujours à traiter ; « À négocier » le sort de la liste « à traiter » sans changer « en hausse ».
  perform pg_temp.egal(pg_temp.a_traiter('espace-a/PERSISTE-4'), true, 'Z-3 ter : 10 -> 12 x4 non décidé : à traiter');
  -- DEUX-A-11 (10 -> 12 -> 11 -> 11) : pas en hausse, jamais à traiter.
  perform pg_temp.egal((select e.en_hausse from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/DEUX-A-11')), false, 'Z-3 ter : 10 -> 12 -> 11 -> 11 : pas en hausse');
  perform pg_temp.egal(pg_temp.a_traiter('espace-a/DEUX-A-11'), false, 'Z-3 ter : 10 -> 12 -> 11 -> 11 : pas à traiter');
end $$;
reset role;

-- ------------------------------------------------------------------ Z-3 bis : « obtenu » puis rachat (le prix obtenu 105 ; le rachat à 111 dépasse l'avant-dernier 110 : en hausse)
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$
begin
  perform pg_temp.egal((select e.en_hausse from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/RACHAT')), true, 'Z-3 bis : RACHAT 100 -> 110 : en hausse');
  perform pg_temp.decider('espace-a/RACHAT', 'a_negocier');
  perform public.noter_resultat_decision(pg_temp.dec('espace-a/RACHAT'), 'obtenu', 105, null, null, current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.a_traiter('espace-a/RACHAT'), false, 'Z-3 bis : prix obtenu 105 : plus à traiter');
end $$;
reset role;
-- Le résultat est noté « il y a 3 jours » (la garde force saisi_le à maintenant : l'administrateur du test la coupe le temps d'une écriture, comme le test 52).
alter table public.resultats_decisions disable trigger ab_resultats_decisions_garde;
update public.resultats_decisions r set saisi_le = ((now() at time zone 'Europe/Paris') - interval '3 days') at time zone 'Europe/Paris' where r.archive_le is null and r.decision_id = (select d.id from public.decisions_hausses d where d.article_fournisseur_id = (select id from p132 where nom = 'espace-a/RACHAT') and d.archive_le is null);
alter table public.resultats_decisions enable trigger ab_resultats_decisions_garde;
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$
begin
  -- Rachat à 111 (aujourd'hui, après le résultat obtenu à 105) : plus cher que l'avant-dernier prix (110) ET que le prix obtenu : en hausse et à traiter.
  perform pg_temp.achat('espace-a', 'A', 'ACH-RACH-3', (select j from jour), jsonb_build_array(pg_temp.ligne('RACHAT', 'Article RACHAT', 10, 1110)));
  perform pg_temp.egal((select e.en_hausse from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/RACHAT')), true, 'Z-3 bis : rachat à 111 contre 110 : en hausse');
  perform pg_temp.egal(pg_temp.a_traiter('espace-a/RACHAT'), true, 'Z-3 bis : obtenu 105 puis rachat à 111 : de nouveau à traiter');
end $$;
reset role;

-- ------------------------------------------------------------------ Z-4 : droits, options, isolement
do $$
declare r text;
begin
  perform pg_temp.egal((select c.reloptions::text from pg_class c where c.oid = 'public.v_hausses_avant'::regclass), '{security_invoker=true}', 'Z-4 : v_hausses_avant en security_invoker');
  perform pg_temp.egal((select c.reloptions::text from pg_class c where c.oid = 'public.v_hausses_passage'::regclass), '{security_invoker=true}', 'Z-4 : v_hausses_passage en security_invoker');
  perform pg_temp.egal((select count(*)::int from pg_class c, aclexplode(c.relacl) a where c.oid = 'public.v_hausses_passage'::regclass and a.grantee = 0), 0, 'Z-4 : v_hausses_passage jamais public');
  foreach r in array array['porte', 'robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.v_hausses_passage', 'select'), true, 'Z-4 : ' || r || ' lit v_hausses_passage');
    perform pg_temp.egal(has_table_privilege(r, 'public.v_hausses_avant', 'select'), true, 'Z-4 : ' || r || ' lit v_hausses_avant');
    perform pg_temp.egal(has_table_privilege(r, 'public.v_hausses_avant', 'insert') or has_table_privilege(r, 'public.v_hausses_avant', 'update') or has_table_privilege(r, 'public.v_hausses_avant', 'delete'), false, 'Z-4 : ' || r || ' n''écrit pas dans v_hausses_avant');
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_class c, aclexplode(c.relacl) a where c.oid = 'public.v_hausses_avant'::regclass and a.grantee = 0), 0, 'Z-4 : jamais public');
end $$;
set role porte;
select pg_temp.entrer('espace-b', 'achats-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_hausses_avant), 0, 'Z-4 : l''espace-b ne voit rien de l''espace-a (v_hausses_avant)');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_passage), 0, 'Z-4 : l''espace-b ne voit rien de l''espace-a (v_hausses_passage)');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_etat), 0, 'Z-4 : l''espace-b ne voit rien de l''espace-a (v_hausses_etat)');
end $$;
reset role;

-- ------------------------------------------------------------------ Z-5 : retour arrière (la règle de 131 revient), puis 131 et 132 rejouées (comme le 2e passage des migrations)
create or replace function pg_temp.forme() returns text language sql as $$
  select pg_get_viewdef('public.v_hausses_etat'::regclass) || coalesce(c.relacl::text, '') || coalesce(c.reloptions::text, '')
         || pg_get_viewdef('public.v_hausses_avant'::regclass) || coalesce(a.relacl::text, '') || coalesce(a.reloptions::text, '')
         || coalesce(pg_get_viewdef(to_regclass('public.v_hausses_passage')), 'sans passage') || coalesce((select p.relacl::text || coalesce(p.reloptions::text, '') from pg_class p where p.oid = to_regclass('public.v_hausses_passage')), '')
    from pg_class c, pg_class a where c.oid = 'public.v_hausses_etat'::regclass and a.oid = 'public.v_hausses_avant'::regclass
$$;
create temp table forme_132 as select pg_temp.forme() as f;
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
create temp table nb_avant as select count(*)::int as n from public.v_hausses_etat;
grant select on nb_avant to public;
reset role;
\ir ../scripts/132-revenir.sql
\ir ../scripts/132-revenir.sql
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$
begin
  perform pg_temp.egal(to_regclass('public.v_hausses_passage') is null, true, 'Z-5 : v_hausses_passage retirée');
  perform pg_temp.egal(to_regclass('public.v_hausses_avant') is not null, true, 'Z-5 : v_hausses_avant (131) reste');
  perform pg_temp.egal((select count(*)::int from public.v_hausses_etat), (select n from nb_avant), 'Z-5 : v_hausses_etat garde ses lignes');
  -- La règle de 131 : « avant » = l'achat PRÉCÉDENT le dernier.
  perform pg_temp.egal((select e.en_hausse from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/PERSISTE')), false, 'Z-5 : 131 : 10 -> 12 -> 12 -> 12 -> 12 n''est plus en hausse');
  perform pg_temp.egal((select e.en_hausse from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/PERSISTE-4')), false, 'Z-5 : 131 : 10 -> 12 x4 n''est plus en hausse');
  perform pg_temp.egal((select v.prix_avant from public.v_hausses_avant v where v.article_fournisseur_id = pg_temp.id('espace-a/EGAL')), 100::numeric, 'Z-5 : 131 : prix d''avant = achat précédent (100 -> 100)');
  perform pg_temp.egal((select e.en_hausse from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('espace-a/ZIGZAG-HAUT')), true, 'Z-5 : 131 : 12 -> 10 -> 11 en hausse');
end $$;
reset role;
\ir ../migrations/132_hausse_persistante.sql
\ir ../migrations/132_hausse_persistante.sql
select pg_temp.egal(pg_temp.forme(), (select f from forme_132), '132 rejouée : mêmes vues, mêmes droits, mêmes options');
-- Le 2e passage des migrations : 131 rejouée PAR-DESSUS 132, puis 132 de nouveau.
\ir ../migrations/131_hausse_sans_seuil.sql
\ir ../migrations/132_hausse_persistante.sql
select pg_temp.egal(pg_temp.forme(), (select f from forme_132), '131 puis 132 rejouées : mêmes vues, mêmes droits, mêmes options');
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select pg_temp.verifier('Z-5 après', 'CENTIME,PERSISTE');
select pg_temp.egal((select count(*)::int from public.v_hausses_etat), (select n from nb_avant), 'Z-5 : v_hausses_etat garde ses lignes après 132 rejouée');
reset role;

-- ------------------------------------------------------------------ Z-6 : vitesse (le compteur du menu lit v_hausses_etat : sous une seconde, comme 131)
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$
declare t0 timestamptz := clock_timestamp(); v_n int;
begin
  select count(*) into v_n from public.v_hausses_etat where a_traiter;
  perform pg_temp.egal(clock_timestamp() - t0 < interval '1 second', true, 'Z-6 : v_hausses_etat se lit en moins d''une seconde');
  t0 := clock_timestamp();
  select count(*) into v_n from public.v_hausses_passage;
  perform pg_temp.egal(clock_timestamp() - t0 < interval '1 second', true, 'Z-6 : v_hausses_passage se lit en moins d''une seconde');
end $$;
reset role;
