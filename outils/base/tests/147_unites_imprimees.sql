-- 147 : « pie », « uni » et « kil » reconnus par normaliser_unite, et les colonnes calculées recalculées (migration 147). Données INVENTÉES.
--   U1  la fonction : « Piè », « PIE », « P.I.E. », « Uni » → u ; « Kil », « KIL » → kg ; les anciennes règles gardées ; AUCUN faux positif (« pied », « pieds »,
--       « km », « kl », « unit », « 2 pc », « pc/m », « pi » restent tels quels) ; forme et droits gardés ; « Piè » devient une unité connue.
--   U2  le recalcul : avec la fonction d'AVANT (scripts/147-revenir.sql), une facture lue avec « Piè », « Uni », « Kil », « pied » ; 147 rejouée :
--       l'unité IMPRIMÉE reste (colonne « unite » inchangée), « unite_normalisee » devient u / u / kg / pied (lignes lues ET articles fournisseur), aucune ligne
--       ni aucun article en plus ou en moins, le lien ligne → article intact ; 147 rejouée une seconde fois : rien ne change.
--   U2b le comptage d avant installation (scripts/147-comptage.sql) se joue en lecture seule.
--   U3  la collision : deux articles SANS référence « Vis jumelle » en « Piè » et en « u » chez le même fournisseur : 147 refuse (detail collision_unite_normalisee),
--       le message liste les deux articles, et RIEN n'est fait (la fonction reste celle d'avant, les colonnes aussi).
\ir aides.inc

-- ------------------------------------------------------------------ U1 : la fonction
do $$
declare v_f regprocedure := 'public.normaliser_unite(text)'::regprocedure; v text[];
begin
  foreach v slice 1 in array array[['Piè', 'u'], ['PIE', 'u'], ['pie', 'u'], ['P.I.E.', 'u'], [' Pie ', 'u'], ['Uni', 'u'], ['UNI', 'u'], ['Kil', 'kg'], ['KIL', 'kg'],
                                   ['PCE', 'u'], ['pc', 'u'], ['Pièces', 'u'], ['Sacs', 'sac'], ['m²', 'm2'], ['kilo', 'kg'],
                                   ['pied', 'pied'], ['pieds', 'pieds'], ['km', 'km'], ['kl', 'kl'], ['unit', 'unit'], ['2 pc', '2pc'], ['pc/m', 'pcm'], ['pi', 'pi'],
                                   ['BAR', 'bar'], ['PAI', 'pai'], ['Bid', 'bid'], ['AER', 'aer'], ['COU', 'cou'], ['ETU', 'etu']] loop
    perform pg_temp.egal(public.normaliser_unite(v[1]), v[2], 'U1 : normaliser_unite(' || v[1] || ')');
  end loop;
  perform pg_temp.egal(public.normaliser_unite(null), '', 'U1 : normaliser_unite(null) inchangée');
  perform pg_temp.egal(public.est_unite_connue('Piè'), true, 'U1 : « Piè » est une unité connue');
  perform pg_temp.egal(public.est_unite_connue('Kil'), true, 'U1 : « Kil » est une unité connue');
  perform pg_temp.egal(public.est_unite_connue('pied'), false, 'U1 : « pied » reste inconnu');
  perform pg_temp.egal((select provolatile::text || proparallel::text from pg_proc where oid = v_f), 'is', 'U1 : normaliser_unite reste immutable parallel safe');
  perform pg_temp.egal(has_function_privilege('robot_lecture', v_f, 'execute'), true, 'U1 : robot_lecture exécute toujours normaliser_unite (058)');
end $$;

-- ------------------------------------------------------------------ U2 : le recalcul, depuis la fonction d'AVANT
\ir ../scripts/147-revenir.sql
do $$ begin perform pg_temp.egal(public.normaliser_unite('Piè'), 'pie', 'U2 : 147-revenir remet la fonction d''avant'); end $$;
create temp table u147 (fournisseur_id uuid, facture_id uuid, agence_id uuid, chantier_id uuid);
grant all on u147 to public;
do $$
declare v_role text := current_user; v_four uuid; v_f uuid; v_ag uuid; v_ch uuid;
begin
  select p.fournisseur_id, p.agence_id, p.chantier_id into v_four, v_ag, v_ch from pg_temp.peupler('espace-a', 'U147', '7147000') p;
  perform pg_temp.entrer('espace-a', 'alice-u147@exemple.test');
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur U147', 'F-147', date '2026-11-03', 100, 20, 120, '{}'::jsonb) returning id into v_f;
  perform pg_temp.redevenir(v_role, 'alice-u147@exemple.test');
  update public.factures set fournisseur_id = v_four where id = v_f;
  perform pg_temp.robot('n8n');
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(
    jsonb_build_object('reference_fournisseur', 'R1', 'designation', 'Vis essai', 'quantite', 1, 'unite', 'Piè', 'prix_unitaire_ht', 10, 'montant_ht', 10, 'taux_tva', 20),
    jsonb_build_object('reference_fournisseur', 'R2', 'designation', 'Coupe essai', 'quantite', 1, 'unite', 'Uni', 'prix_unitaire_ht', 20, 'montant_ht', 20, 'taux_tva', 20),
    jsonb_build_object('reference_fournisseur', 'R3', 'designation', 'Profil essai', 'quantite', 2, 'unite', 'Kil', 'prix_unitaire_ht', 15, 'montant_ht', 30, 'taux_tva', 20),
    jsonb_build_object('designation', 'Tasseau essai', 'quantite', 4, 'unite', 'pied', 'prix_unitaire_ht', 10, 'montant_ht', 40, 'taux_tva', 20)), 'n8n');
  perform pg_temp.redevenir(v_role, 'alice-u147@exemple.test');
  -- Acceptée (comme peupler) : les lignes sont alors reliées à leurs articles fournisseur.
  update public.factures set statut = 'acceptee', etablissement_id = v_ag, chantier_id = v_ch, decide_par = 'alice-u147@exemple.test', decide_par_id = gen_random_uuid() where id = v_f;
  insert into u147 values (v_four, v_f, v_ag, v_ch);
end $$;
create temp table u147_avant as
  select l.id, l.unite, l.unite_normalisee, x.article_fournisseur_id
    from public.lignes_facture_lues l
    left join public.lignes_facture_articles x on x.espace_id = l.espace_id and x.ligne_id = l.id and x.archive_le is null
   where l.espace_id = 'espace-a' and l.facture_id = (select facture_id from u147) and l.archive_le is null;
do $$
begin
  perform pg_temp.egal((select string_agg(unite_normalisee, ',' order by unite collate "C") from u147_avant), 'kil,pie,uni,pied', 'U2 : avant 147, les trois abréviations sont inconnues');
  perform pg_temp.egal((select count(*) from u147_avant where article_fournisseur_id is not null)::int, 4, 'U2 : les quatre lignes sont liées à un article');
end $$;
select count(*) as nb_articles_avant from public.articles_fournisseur where espace_id = 'espace-a' \gset
select count(*) as nb_lignes_avant from public.lignes_facture_lues where espace_id = 'espace-a' \gset
\ir ../migrations/147_unites_imprimees.sql
\ir ../migrations/147_unites_imprimees.sql
do $$
begin
  perform pg_temp.egal((select string_agg(l.unite || '=' || l.unite_normalisee, ',' order by l.unite collate "C")
                          from public.lignes_facture_lues l where l.id in (select id from u147_avant)), 'Kil=kg,Piè=u,Uni=u,pied=pied',
                       'U2 : après 147, unité imprimée gardée, unité normalisée recalculée (lignes lues)');
  perform pg_temp.egal((select string_agg(a.unite || '=' || a.unite_normalisee, ',' order by a.unite collate "C")
                          from public.articles_fournisseur a where a.espace_id = 'espace-a' and a.id in (select article_fournisseur_id from u147_avant)), 'Kil=kg,Piè=u,Uni=u,pied=pied',
                       'U2 : après 147, unité imprimée gardée, unité normalisée recalculée (articles fournisseur)');
  perform pg_temp.egal((select count(*) from u147_avant v join public.lignes_facture_articles x on x.espace_id = 'espace-a' and x.ligne_id = v.id
                         and x.archive_le is null and x.article_fournisseur_id = v.article_fournisseur_id)::int, 4, 'U2 : le lien ligne → article est intact');
end $$;
select (count(*) = :nb_articles_avant) as memes_articles from public.articles_fournisseur where espace_id = 'espace-a' \gset
select (count(*) = :nb_lignes_avant) as memes_lignes from public.lignes_facture_lues where espace_id = 'espace-a' \gset
select pg_temp.egal(:'memes_articles'::boolean, true, 'U2 : aucun article en plus ou en moins');
select pg_temp.egal(:'memes_lignes'::boolean, true, 'U2 : aucune ligne en plus ou en moins');

-- Le comptage d'avant installation (lecture seule) se joue sans erreur dans un espace posé.
select pg_temp.entrer('espace-a', 'alice-u147@exemple.test');
\ir ../scripts/147-comptage.sql

-- ------------------------------------------------------------------ U3 : la collision (dans une transaction annulée)
begin;
\ir ../scripts/147-revenir.sql
do $$
declare v_role text := current_user; v_f uuid;
begin
  perform pg_temp.entrer('espace-a', 'alice-u147@exemple.test');
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur U147', 'F-147b', date '2026-11-04', 20, 4, 24, '{}'::jsonb) returning id into v_f;
  perform pg_temp.redevenir(v_role, 'alice-u147@exemple.test');
  update public.factures set fournisseur_id = (select fournisseur_id from u147) where id = v_f;
  perform pg_temp.robot('n8n');
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(
    jsonb_build_object('designation', 'Vis jumelle', 'quantite', 1, 'unite', 'Piè', 'prix_unitaire_ht', 10, 'montant_ht', 10, 'taux_tva', 20),
    jsonb_build_object('designation', 'Vis jumelle', 'quantite', 1, 'unite', 'u', 'prix_unitaire_ht', 10, 'montant_ht', 10, 'taux_tva', 20)), 'n8n');
  perform pg_temp.redevenir(v_role, 'alice-u147@exemple.test');
  update public.factures set statut = 'acceptee', etablissement_id = (select agence_id from u147), chantier_id = (select chantier_id from u147),
         decide_par = 'alice-u147@exemple.test', decide_par_id = gen_random_uuid() where id = v_f;
  perform pg_temp.egal((select count(*) from public.articles_fournisseur a where a.espace_id = 'espace-a' and a.designation = 'Vis jumelle')::int, 2,
                       'U3 : deux articles sans référence, « Piè » et « u », avant 147');
end $$;
savepoint avant_147;
\set ON_ERROR_STOP 0
\ir ../migrations/147_unites_imprimees.sql
\set ON_ERROR_STOP 1
rollback to savepoint avant_147;
select (:'LAST_ERROR_MESSAGE' like '147 : des articles fournisseur sans référence deviendraient jumeaux%') as collision_refusee,
       (select count(*) from public.articles_fournisseur a where a.espace_id = 'espace-a' and a.designation = 'Vis jumelle'
           and strpos(:'LAST_ERROR_MESSAGE', a.id::text) > 0) as articles_cites \gset
select pg_temp.egal(:'collision_refusee'::boolean, true, 'U3 : 147 refuse la collision');
select pg_temp.egal(:'articles_cites'::int, 2, 'U3 : le message cite les deux articles');
do $$ begin
  perform pg_temp.egal(public.normaliser_unite('Piè'), 'pie', 'U3 : refus = rien de fait (la fonction reste celle d''avant)');
  perform pg_temp.egal((select count(*) from public.articles_fournisseur a where a.espace_id = 'espace-a' and a.designation = 'Vis jumelle' and a.unite_normalisee = 'pie')::int, 1,
                       'U3 : refus = colonnes non recalculées');
end $$;
rollback;
do $$ begin perform pg_temp.egal(public.normaliser_unite('Piè'), 'u', 'U3 : après la transaction annulée, 147 est en place'); end $$;
