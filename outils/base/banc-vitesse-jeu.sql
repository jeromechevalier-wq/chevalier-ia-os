-- Jeu INVENTÉ du banc de vitesse (banc-vitesse.mjs) : :n factures de 10 lignes, 60 fournisseurs, 150 chantiers, 4 factures sur 5 acceptées.
-- :cas = charge (2 BL cités par facture, BL reçus = 4/5 des factures, 1 sur 4 lié) | sans-bl (aucun BL reçu, 1 facture sur 4 en cite)
--        | negociations (comme charge, avec 20 négociations ouvertes). Base JETABLE seulement : ne jamais le jouer ailleurs.
\set ON_ERROR_STOP on
select set_config('app.espace_id', 'espace-volume', false), set_config('app.utilisateur', 'alice@exemple.test', false), set_config('app.par_ou', 'ecran', false);
create function pg_temp.i(p_type text, p_n bigint) returns uuid language sql immutable as $$ select (p_type || '0000000-0000-4000-8000-' || lpad(p_n::text, 12, '0'))::uuid $$;
create function pg_temp.sir(p_g bigint) returns text language sql immutable as $$ select '910' || lpad(p_g::text, 5, '0') || k::text from generate_series(0, 9) k where public.luhn_valide('910' || lpad(p_g::text, 5, '0') || k::text) limit 1 $$;
set session_replication_role = replica;
\set s 60
select greatest(600, :n * 2) as na \gset
insert into public.fournisseurs (id, siren, nom, espace_id) select pg_temp.i('5', g), pg_temp.sir(g), 'Fournisseur ' || g, 'espace-volume' from generate_series(0, :s - 1) g;
insert into public.etablissements_fournisseur (id, fournisseur_id, nom_agence, ville, espace_id) select pg_temp.i('4', g), pg_temp.i('5', g), 'Agence ' || g, 'Ville', 'espace-volume' from generate_series(0, :s - 1) g;
insert into public.chantiers (id, nom, code, espace_id, cree_par) select pg_temp.i('8', g), 'Chantier ' || g, 'C' || g, 'espace-volume', 'alice@exemple.test' from generate_series(0, 149) g;
insert into public.factures_identite (id, fournisseur_siren, numero_normalise, fournisseur_id, etablissement_id, chantier_id, espace_id)
  select pg_temp.i('1', g), pg_temp.sir(g % :s), 'N' || g, pg_temp.i('5', g % :s), pg_temp.i('4', g % :s), pg_temp.i('8', g % 150), 'espace-volume' from generate_series(1, :n) g;
insert into public.factures_scans (id, facture_id, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction, source_nom, source_ref, fournisseur_siren, numero_normalise, espace_id)
  select pg_temp.i('2', g), pg_temp.i('1', g), 'Fournisseur ' || g % :s, 'N' || g, current_date - (g % 500), 1000, 200, 1200, 'facture',
    jsonb_build_object('numero', 'N' || g, 'fournisseur', jsonb_build_object('siren', pg_temp.sir(g % :s)),
      'lignes_lues', (select jsonb_agg(10 * (10 + ((g * 7 + p) % 11) / 10.0) order by p) from generate_series(1, 10) p),
      'lignes', (select jsonb_agg(jsonb_build_object('reference_fournisseur', 'R' || p, 'designation', 'Article de test numéro ' || p, 'quantite', 10, 'unite', 'u', 'prix_unitaire_ht', 10, 'montant_ht', 100)) from generate_series(1, 10) p),
      'bons', case when :'cas' = 'sans-bl' and g % 4 <> 0 then '[]'::jsonb else jsonb_build_array(jsonb_build_object('numero', 'BL-' || (200000 + g), 'premiere_ligne', 1, 'derniere_ligne', 5, 'chantier', 'Chantier ' || g % 150), jsonb_build_object('numero', 'BL-' || (100000 + g), 'premiere_ligne', 6, 'derniere_ligne', 10)) end),
    'lecture:courrier', 'volume-' || g, pg_temp.sir(g % :s), 'N' || g, 'espace-volume' from generate_series(1, :n) g;
insert into public.articles_fournisseur (id, fournisseur_id, reference, designation, unite, espace_id, cree_par)
  select pg_temp.i('9', k), pg_temp.i('5', k % :s), 'R' || k, 'Article ' || k, 'u', 'espace-volume', 'alice@exemple.test' from generate_series(0, :na - 1) k;
insert into public.lignes_facture_lues (id, facture_id, scan_id, position, reference_fournisseur, designation, quantite, unite, prix_unitaire_ht, montant_ht, taux_tva, source_nom, source_ref, espace_id)
  select pg_temp.i('a', g * 100::bigint + p), pg_temp.i('1', g), pg_temp.i('2', g), p, 'R' || p, 'Article de test', 10, 'u', 10 + ((g * 7 + p) % 11) / 10.0, 10 * (10 + ((g * 7 + p) % 11) / 10.0), 20,
         'lecture:courrier', 'volume-' || g || '-' || p, 'espace-volume' from generate_series(1, :n) g, generate_series(1, 10) p;
insert into public.lignes_facture_articles (ligne_id, article_fournisseur_id, espace_id, cree_par)
  select pg_temp.i('a', g * 100::bigint + p), pg_temp.i('9', (g % :s) + :s * (((g / :s) * 7 + p * 13) % (:na / :s))), 'espace-volume', 'alice@exemple.test' from generate_series(1, :n) g, generate_series(1, 10) p;
insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, decide_le, espace_id, cree_par)
  select pg_temp.i('1', g), 'accepter', 'alice@exemple.test', gen_random_uuid(), now(), 'espace-volume', 'alice@exemple.test' from generate_series(1, :n) g where g % 5 <> 0;
insert into public.articles_reference (id, nom, unite_reference, actif, espace_id, cree_par)
  select pg_temp.i('b', a), 'Groupe ' || a, 'u', true, 'espace-volume', 'alice@exemple.test' from generate_series(0, :na / 10 - 1) a;
insert into public.rapprochements_articles_tous (article_fournisseur_id, article_reference_id, coefficient, valide_par, valide_le, espace_id, cree_par)
  select pg_temp.i('9', a * 3 + m), pg_temp.i('b', a), 1, 'alice@exemple.test', now(), 'espace-volume', 'alice@exemple.test' from generate_series(0, :na / 10 - 1) a, generate_series(0, 2) m;
insert into public.achats_bl_recus (id, source_nom, source_ref, origine_module, origine_courriel_id, origine_piece_id, fichier_path, nom_fichier, type_mime, recu_le, espace_id)
  select pg_temp.i('3', g), 'courriel:courrier', pg_temp.i('6', g) || '/' || pg_temp.i('7', g), 'courrier', pg_temp.i('6', g), pg_temp.i('7', g), 'courrier/' || g, 'bl-' || g || '.pdf', 'application/pdf',
         now() - make_interval(mins => g), 'espace-volume' from generate_series(1, :n * 4 / 5) g where :'cas' <> 'sans-bl';
insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, fournisseur, siren, date_bon, etat, essai, modele, lecture_ref, espace_id)
  select pg_temp.i('3', g), 'ia', 'lecture', (200000 + g)::text, 'Fournisseur ' || g % :s, pg_temp.sir(g % :s), current_date - (g % 500) - 3, 'lu', 1, 'exemple/modele', g || '/1', 'espace-volume' from generate_series(1, :n * 4 / 5) g where :'cas' <> 'sans-bl';
insert into public.achats_bl_liens (facture_id, bon_numero, bl_recu_id, geste, cle_facture_vue, cle_bl_vue, espace_id, cree_par, par_ou)
  select pg_temp.i('1', g), 'BL-' || (200000 + g), pg_temp.i('3', g), 'valide', (200000 + g)::text, (200000 + g)::text, 'espace-volume', 'alice@exemple.test', 'ecran' from generate_series(1, :n / 4) g where :'cas' <> 'sans-bl';
-- Cas « negociations » : 20 négociations ouvertes (sans elles, l'écran des négociations ne montre rien).
insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, article_reference_id, coefficient_decision, decide_par, decide_le, espace_id, cree_par, modifie_par)
  select r.article_fournisseur_id, 'a_negocier', 10, current_date, r.article_reference_id, 1, 'alice@exemple.test', now(), 'espace-volume', 'alice@exemple.test', 'alice@exemple.test'
    from public.rapprochements_articles_tous r where :'cas' = 'negociations' order by r.article_fournisseur_id limit 20;
set session_replication_role = origin;
analyze;
