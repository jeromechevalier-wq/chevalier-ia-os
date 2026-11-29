-- 18 : le prix d'achat RÉEL des articles du futur Devis 0.2.0 (migration 016). Données INVENTÉES (marques MARQA / MARQB, « PR5 »).
-- DB1 : droits et structure (porte écrit le lien ; robot_reflets et indicateurs lisent seulement ; vues en lecture pour les trois ;
--       registre « source » ; « + » au mode d'emploi ; déclencheur ; vues security_invoker ; colonnes du résumé dans l'ordre).
-- DB2 : le lien et la conversion d'unités (sac de 25 kg vendu au kg ; carton de 1,44 m² vendu au m²).
-- DB3 : les factures prises en compte (acceptées, archivées comprises) et ignorées (refusées, à valider, rouvertes puis refusées,
--       rapprochement suggéré par l'IA non validé, rapprochement dissocié) ; fenêtre de 6 mois ; écart avec la fiche.
-- DB4 : plusieurs références pour un article ; un lien retiré ; un article lié sans facture.
-- DB5 : gardes des valeurs et des types (quantité, unicité, ouvrage, texte, référence désactivée).
-- DB6 : isolement entre les espaces A et B, sous les trois rôles.
-- DB7 : pas de suppression, journal, par_ou et cree_par remplis par la base.
-- DB8 : les arrondis du résumé (55 € / 3 = 18,33 ; écart avec la fiche à 18,33 puis 18,00).
-- Les factures sont datées PAR RAPPORT AU JOUR (calculé une seule fois, table « jour ») : le test reste juste avec le temps.
\ir aides.inc

-- DB1 : les droits et la structure, après le 2e passage des migrations (tester.js les joue deux fois).
do $$
declare r text; d text; o text; v text := '';
begin
  foreach r in array array['porte', 'robot_reflets', 'indicateurs'] loop
    foreach d in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] loop
      if has_table_privilege(r, 'public.articles_vente_references', d)
         is distinct from (d = 'SELECT' or (r = 'porte' and d in ('INSERT', 'UPDATE'))) then
        v := v || format(' articles_vente_references:%s/%s', r, d);
      end if;
      foreach o in array array['v_prix_achat_article_vente_lignes', 'v_prix_achat_article_vente'] loop
        if has_table_privilege(r, 'public.' || o, d) is distinct from (d = 'SELECT') then
          v := v || format(' %s:%s/%s', o, r, d);
        end if;
      end loop;
    end loop;
    if not has_function_privilege(r, 'public.articles_vente_references_coherentes()'::regprocedure, 'execute') then
      raise exception 'DB1 : % ne peut pas lancer articles_vente_references_coherentes()', r;
    end if;
  end loop;
  if v <> '' then raise exception 'DB1 : droits faux :%', v; end if;
  perform pg_temp.egal((select nature from public.registre_tables where nom_table = 'articles_vente_references'), 'source', 'DB1 : registre');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table like 'v_prix_achat%'), 0, 'DB1 : les vues hors du registre');
  perform pg_temp.egal((select creer from public.mode_emploi_objets where objet = 'articles_vente_references'), true, 'DB1 : mode d''emploi « + »');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgname = 'ac_articles_vente_references_coherentes'), 1, 'DB1 : le déclencheur');
  perform pg_temp.egal((select count(*)::int from pg_class where relnamespace = 'public'::regnamespace and relkind = 'v'
                          and relname in ('v_prix_achat_article_vente_lignes', 'v_prix_achat_article_vente')
                          and 'security_invoker=true' = any (reloptions)), 2, 'DB1 : les deux vues en security_invoker');
  perform pg_temp.egal((select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns
                          where table_schema = 'public' and table_name = 'v_prix_achat_article_vente'),
    'article_vente_id,libelle,unite,prix_achat_fiche,nb_references,nb_lignes,dernier_prix,derniere_date,dernier_fournisseur_id,'
    'dernier_fournisseur,derniere_facture_id,ecart_fiche_pct,nb_lignes_6_mois,premiere_date_6_mois,premier_prix_6_mois,prix_min_6_mois,'
    'prix_moyen_6_mois,variation_6_mois_pct', 'DB1 : colonnes du résumé, dans l''ordre');
  perform pg_temp.egal((select string_agg(data_type, ',' order by column_name) from information_schema.columns
                          where table_schema = 'public' and table_name = 'v_prix_achat_article_vente'
                            and column_name in ('nb_references', 'nb_lignes', 'nb_lignes_6_mois')),
                       'integer,integer,integer', 'DB1 : compteurs en integer');
  perform pg_temp.egal((select count(*)::int from information_schema.columns where table_schema = 'public'
                          and table_name = 'articles_vente_references' and column_name in ('rang', 'coefficient')), 0,
                       'DB1 : ni « rang » ni « coefficient »');
end $$;

-- La voie de la porte (DB7 : par_ou est rempli d'après ce réglage, jamais d'après la requête).
select set_config('app.par_ou', 'ecran', false);
-- Le jour (heure de Paris), calculé UNE fois : les dates des factures et les attendus le lisent (pas de piège à minuit).
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
grant select on jour to public;

-- facture(marque, siren, numéro, il y a N jours, référence du fournisseur, quantité, montant) : écrite par le robot, comme dans peupler
-- (la facture, puis ses lignes par remplacer_lignes_facture) ; la décision est prise ensuite par la personne.
create or replace function pg_temp.facture(p_marque text, p_siren text, p_num text, p_jours int, p_ref text, p_q numeric, p_m numeric)
returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur');
begin
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur ' || p_marque, p_num, (select j from jour) - p_jours, p_m, 0, p_m,
          jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', p_siren)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(jsonb_build_object('reference_fournisseur', p_ref,
     'designation', 'Produit ' || p_ref || ' ' || p_marque, 'quantite', p_q, 'unite', 'sac', 'prix_unitaire_ht', p_m / p_q,
     'montant_ht', p_m, 'taux_tva', 20)), 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
grant execute on function pg_temp.facture(text, text, text, int, text, numeric, numeric) to public;

set role porte;
-- DB6 : l'espace B d'abord (sa référence, sa facture acceptée, son article de vente, son lien).
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7900001');
grant select on ids_b to public;
do $$
declare v_qui text := 'alice-marqb@exemple.test'; v_f uuid; v_ref uuid; v_a uuid; v_lien uuid;
begin
  v_ref := public.creer_article_reference('Ciment PR5 MARQB', 'sac', v_qui);
  v_f := pg_temp.facture('MARQB', pg_temp.siren('7900001'), 'B-PR5-1', 10, 'REF-PR5', 1, 70);
  update public.factures set statut = 'acceptee', etablissement_id = (select agence_id from ids_b), decide_par = v_qui,
    decide_par_id = gen_random_uuid() where id = v_f;
  perform public.valider_rapprochement((select id from public.articles_fournisseur where reference = 'REF-PR5'), v_ref, 1, v_qui);
  insert into public.articles_vente (libelle, unite, prix_achat) values ('Ciment au kg PR5 MARQB', 'kg', 2) returning id into v_a;
  insert into public.articles_vente_references (article_vente_id, article_reference_id, quantite_vente_par_reference)
  values (v_a, v_ref, 25) returning id into v_lien;
  perform pg_temp.egal((select dernier_prix from public.v_prix_achat_article_vente where article_vente_id = v_a), 2.80, 'DB6 : le prix de B, vu dans B');
  create temp table xb as select v_a as article_id, v_ref as ref_id, v_lien as lien_id;
end $$;
grant select on xb to public;

-- L'espace A.
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7800001');
grant select on ids_a to public;
do $$
declare
  v_qui text := 'alice-marqa@exemple.test'; v_qid uuid := gen_random_uuid(); v_s text := pg_temp.siren('7800001');
  v_ag uuid := (select agence_id from ids_a); v_j date := (select j from jour);
  f1 uuid; f2 uuid; f3 uuid; f4 uuid; f5 uuid; f6 uuid; f7 uuid; f8 uuid; f9 uuid; f10 uuid;
  v_ref uuid; v_ref2 uuid; v_ref_c uuid; v_ref_off uuid; af1 uuid; af2 uuid; af3 uuid;
  v_a uuid; v_c uuid; v_sans uuid; v_ouv uuid; v_txt uuid; v_nc uuid; v_lien uuid; v_lien2 uuid; v_lien_nc uuid; v_ancien uuid; v_tiers uuid;
  v_res record; v_n int;
begin
  -- Les factures de A (voir le tableau du brief : L1 à L8).
  v_ref := public.creer_article_reference('Ciment PR5 MARQA', 'sac', v_qui);
  f1 := pg_temp.facture('MARQA', v_s, 'A-PR5-1', 40, 'REF-PR5', 2, 100);        -- L1 acceptée, 50 € le sac
  f2 := pg_temp.facture('MARQA', v_s, 'A-PR5-2', 20, 'REF-LOT-PR5', 1, 104);    -- L2 acceptée, lot de 2 sacs (coefficient 0,5) : 52 € le sac
  f3 := pg_temp.facture('MARQA', v_s, 'A-PR5-3', 5, 'REF-PR5', 4, 220);         -- L3 acceptée puis archivée, 55 € le sac
  f4 := pg_temp.facture('MARQA', v_s, 'A-PR5-4', 2, 'REF-PR5', 1, 999);         -- L4 refusée
  f5 := pg_temp.facture('MARQA', v_s, 'A-PR5-5', 3, 'REF-PR5', 1, 777);         -- L5 acceptée, rouverte, puis refusée
  f6 := pg_temp.facture('MARQA', v_s, 'A-PR5-6', 1, 'REF-PR5', 1, 888);         -- L6 à valider
  f7 := pg_temp.facture('MARQA', v_s, 'A-PR5-7', 400, 'REF-PR5', 1, 40);        -- L7 acceptée, hors des 6 mois
  f8 := pg_temp.facture('MARQA', v_s, 'A-PR5-8', 4, 'REF-IA-PR5', 1, 600);      -- L8 acceptée, rapprochement suggéré par l'IA, non validé
  update public.factures set statut = 'acceptee', etablissement_id = v_ag, decide_par = v_qui, decide_par_id = v_qid
   where id in (f1, f2, f3, f5, f7, f8);
  update public.factures set statut = 'refusee', motif_refus = 'Refus PR5', decide_par = v_qui, decide_par_id = v_qid where id = f4;
  perform public.archiver_facture(f3, v_qui, v_qid);
  perform public.rouvrir_facture(f5, 'Erreur PR5', v_qui, v_qid);
  update public.factures set statut = 'refusee', motif_refus = 'Refus PR5', decide_par = v_qui, decide_par_id = v_qid where id = f5;
  select id into af1 from public.articles_fournisseur where reference = 'REF-PR5';
  select id into af2 from public.articles_fournisseur where reference = 'REF-LOT-PR5';
  select id into af3 from public.articles_fournisseur where reference = 'REF-IA-PR5';
  perform public.valider_rapprochement(af1, v_ref, 1, v_qui);
  perform public.valider_rapprochement(af2, v_ref, 0.5, v_qui);
  perform public.suggerer_rapprochement(af3, v_ref, 1, 'n8n');

  -- DB2 : le lien se crée (défaut 1), puis 25 kg par sac.
  insert into public.articles_vente (libelle, unite, prix_achat) values ('Ciment au kg PR5 MARQA', 'kg', 2.00) returning id into v_a;
  insert into public.articles_vente_references (article_vente_id, article_reference_id) values (v_a, v_ref) returning id into v_lien;
  perform pg_temp.egal((select quantite_vente_par_reference from public.articles_vente_references where id = v_lien), 1::numeric,
                       'DB2 : conversion par défaut');
  update public.articles_vente_references set quantite_vente_par_reference = 25 where id = v_lien;
  perform pg_temp.egal((select prix_unite_vente from public.v_prix_achat_article_vente_lignes where facture_id = f1), 2::numeric,
                       'DB2 : L1, 50 € le sac = 2 € le kg');
  perform pg_temp.egal((select quantite_unite_vente from public.v_prix_achat_article_vente_lignes where facture_id = f1), 50::numeric,
                       'DB2 : L1, 2 sacs = 50 kg');
  perform pg_temp.egal((select prix_unite_vente from public.v_prix_achat_article_vente_lignes where facture_id = f2), 2.08,
                       'DB2 : L2, lot de 2 sacs à 104 € = 2,08 € le kg');
  -- DB2 : carton de 1,44 m² à 72 €, vendu au m² : 50,00 € le m².
  v_ref_c := public.creer_article_reference('Carrelage PR5 MARQA', 'carton', v_qui);
  f10 := pg_temp.facture('MARQA', v_s, 'A-PR5-10', 6, 'REF-CARREAU-PR5', 1, 72);
  update public.factures set statut = 'acceptee', etablissement_id = v_ag, decide_par = v_qui, decide_par_id = v_qid where id = f10;
  perform public.valider_rapprochement((select id from public.articles_fournisseur where reference = 'REF-CARREAU-PR5'), v_ref_c, 1, v_qui);
  insert into public.articles_vente (libelle, unite, prix_achat) values ('Carrelage PR5 MARQA', 'm2', 50) returning id into v_c;
  insert into public.articles_vente_references (article_vente_id, article_reference_id, quantite_vente_par_reference) values (v_c, v_ref_c, 1.44);
  perform pg_temp.egal((select dernier_prix from public.v_prix_achat_article_vente where article_vente_id = v_c), 50.00,
                       'DB2 : carton de 1,44 m² à 72 € = 50,00 € le m²');

  -- DB3 : les chiffres de l'article au kg.
  select * into v_res from public.v_prix_achat_article_vente where article_vente_id = v_a;
  perform pg_temp.egal(v_res.dernier_prix, 2.20, 'DB3 : dernier prix (L3, archivée, compte)');
  perform pg_temp.egal(v_res.derniere_date, v_j - 5, 'DB3 : date du dernier prix');
  perform pg_temp.egal(v_res.derniere_facture_id, f3, 'DB3 : facture du dernier prix');
  perform pg_temp.egal(v_res.dernier_fournisseur_id, (select fournisseur_id from ids_a), 'DB3 : fournisseur du dernier prix');
  perform pg_temp.egal(v_res.nb_references, 1, 'DB3 : une référence');
  perform pg_temp.egal(v_res.nb_lignes, 4, 'DB3 : 4 lignes (L1, L2, L3, L7)');
  perform pg_temp.egal(v_res.nb_lignes_6_mois, 3, 'DB3 : 3 lignes dans les 6 mois (L7 hors fenêtre)');
  perform pg_temp.egal(v_res.premiere_date_6_mois, v_j - 40, 'DB3 : première date de la fenêtre');
  perform pg_temp.egal(v_res.premier_prix_6_mois, 2.00, 'DB3 : premier prix de la fenêtre');
  perform pg_temp.egal(v_res.prix_min_6_mois, 2.00, 'DB3 : prix minimum');
  perform pg_temp.egal(v_res.prix_moyen_6_mois, 2.12, 'DB3 : prix moyen pondéré (424 € / 200 kg)');
  perform pg_temp.egal(v_res.variation_6_mois_pct, 10.00, 'DB3 : variation sur 6 mois');
  perform pg_temp.egal(v_res.prix_achat_fiche, 2.00, 'DB3 : prix de la fiche');
  perform pg_temp.egal(v_res.ecart_fiche_pct, 10.00, 'DB3 : écart avec la fiche');
  -- DB3 : L4, L5, L6, L8 n'apparaissent nulle part.
  perform pg_temp.egal((select count(*)::int from public.v_prix_achat_article_vente_lignes where facture_id in (f4, f5, f6, f8)), 0,
                       'DB3 : refusée, rouverte puis refusée, à valider, suggestion de l''IA : ignorées');
  perform pg_temp.egal((select count(*)::int from public.v_prix_achat_article_vente where derniere_facture_id in (f4, f5, f6, f8)), 0,
                       'DB3 : aucune facture ignorée comme dernier prix');
  perform pg_temp.egal((select count(*)::int from public.v_prix_achat_article_vente_lignes where facture_id = f7), 1, 'DB3 : L7 compte (hors fenêtre)');
  -- DB3 : la fiche prend le prix réel (arrondi) : l'écart revient à 0.
  update public.articles_vente set prix_achat = 2.20 where id = v_a;
  perform pg_temp.egal((select ecart_fiche_pct from public.v_prix_achat_article_vente where article_vente_id = v_a), 0.00,
                       'DB3 : écart nul après la recopie du prix réel');
  -- DB3 : un rapprochement dissocié ne compte plus ; revalidé, il revient.
  -- A43 b (029) : un groupe ne descend plus à 1 article. Mise en place adaptée : un 3e article validé SANS ligne de facture rejoint le groupe
  -- (il ne change aucun prix), pour que la dissociation de af2 laisse 2 articles ; il ressort après le contrôle.
  v_tiers := public.article_pour_ligne((select fournisseur_id from ids_a), 'REF-TIERS-PR5', 'Ciment tiers PR5 MARQA', 'sac', null, null, v_qui, null);
  perform public.valider_rapprochement(v_tiers, v_ref, 1, v_qui);
  perform pg_temp.egal((select nb_lignes from public.v_prix_achat_article_vente where article_vente_id = v_a), 4, 'DB3 : le 3e article sans ligne ne change rien');
  perform public.dissocier_rapprochement(af2, v_qui);
  perform pg_temp.egal((select count(*)::int from public.v_prix_achat_article_vente_lignes where facture_id = f2), 0, 'DB3 : L2 dissociée, absente');
  perform pg_temp.egal((select nb_lignes from public.v_prix_achat_article_vente where article_vente_id = v_a), 3, 'DB3 : 3 lignes après dissociation');
  perform public.valider_rapprochement(af2, v_ref, 0.5, v_qui);
  perform pg_temp.egal((select nb_lignes from public.v_prix_achat_article_vente where article_vente_id = v_a), 4, 'DB3 : L2 revenue');
  perform public.dissocier_rapprochement(v_tiers, v_qui);
  perform pg_temp.egal((select nb_lignes from public.v_prix_achat_article_vente where article_vente_id = v_a), 4, 'DB3 : le 3e article ressorti, rien ne change');

  -- DB4 : une 2e référence (60 € le sac, il y a 3 jours) : le dernier prix devient 2,40, toutes références confondues.
  v_ref2 := public.creer_article_reference('Ciment bis PR5 MARQA', 'sac', v_qui);
  f9 := pg_temp.facture('MARQA', v_s, 'A-PR5-9', 3, 'REF-BIS-PR5', 1, 60);
  update public.factures set statut = 'acceptee', etablissement_id = v_ag, decide_par = v_qui, decide_par_id = v_qid where id = f9;
  perform public.valider_rapprochement((select id from public.articles_fournisseur where reference = 'REF-BIS-PR5'), v_ref2, 1, v_qui);
  insert into public.articles_vente_references (article_vente_id, article_reference_id, quantite_vente_par_reference)
  values (v_a, v_ref2, 25) returning id into v_lien2;
  select * into v_res from public.v_prix_achat_article_vente where article_vente_id = v_a;
  perform pg_temp.egal(v_res.dernier_prix, 2.40, 'DB4 : dernier prix, deux références');
  perform pg_temp.egal(v_res.nb_references, 2, 'DB4 : deux références');
  -- DB4 : le lien retiré : retour à 2,20.
  update public.articles_vente_references set actif = false where id = v_lien2;
  select * into v_res from public.v_prix_achat_article_vente where article_vente_id = v_a;
  perform pg_temp.egal(v_res.dernier_prix, 2.20, 'DB4 : retour au prix de la 1re référence');
  perform pg_temp.egal(v_res.nb_references, 1, 'DB4 : une référence après retrait');
  -- DB4 : un article lié sans aucune facture : une ligne, nb_lignes = 0, prix vides.
  insert into public.articles_vente (libelle, unite, prix_achat) values ('Sable PR5 MARQA', 'kg', 1) returning id into v_sans;
  insert into public.articles_vente_references (article_vente_id, article_reference_id)
  values (v_sans, public.creer_article_reference('Sable PR5 MARQA', 'sac', v_qui));
  select * into v_res from public.v_prix_achat_article_vente where article_vente_id = v_sans;
  perform pg_temp.egal(v_res.nb_lignes, 0, 'DB4 : article sans facture, 0 ligne');
  perform pg_temp.egal(v_res.nb_lignes_6_mois, 0, 'DB4 : article sans facture, 0 ligne sur 6 mois');
  perform pg_temp.egal(v_res.dernier_prix is null and v_res.ecart_fiche_pct is null and v_res.variation_6_mois_pct is null, true,
                       'DB4 : article sans facture, prix vides');

  -- DB5 : les gardes des valeurs.
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_references (article_vente_id, article_reference_id, quantite_vente_par_reference) values (%L, %L, 0)', v_sans, v_ref),
                               'MESSAGE:articles_vente_references_quantite_check');
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_references (article_vente_id, article_reference_id, quantite_vente_par_reference) values (%L, %L, -1)', v_sans, v_ref),
                               'MESSAGE:articles_vente_references_quantite_check');
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_references (article_vente_id, article_reference_id, quantite_vente_par_reference) values (%L, %L, 1.1234567)', v_sans, v_ref),
                               'MESSAGE:articles_vente_references_quantite_check');
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_references (article_vente_id, article_reference_id, quantite_vente_par_reference) values (%L, %L, 1000001)', v_sans, v_ref),
                               'MESSAGE:articles_vente_references_quantite_check');
  -- DB5 : le même couple actif deux fois, refusé ; après retrait, il se refait ; réactiver l'ancien est alors refusé.
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_references (article_vente_id, article_reference_id) values (%L, %L)', v_a, v_ref),
                               'MESSAGE:articles_vente_references_unique');
  insert into public.articles_vente_references (article_vente_id, article_reference_id) values (v_sans, v_ref) returning id into v_ancien;
  update public.articles_vente_references set actif = false where id = v_ancien;
  insert into public.articles_vente_references (article_vente_id, article_reference_id) values (v_sans, v_ref);
  perform pg_temp.doit_echouer(format('update public.articles_vente_references set actif = true where id = %L', v_ancien),
                               'MESSAGE:articles_vente_references_unique');
  -- DB5 : les gardes des types.
  insert into public.articles_vente (libelle, unite, type) values ('Ouvrage PR5 MARQA', 'u', 'compose') returning id into v_ouv;
  insert into public.articles_vente (libelle, type) values ('Conditions PR5 MARQA', 'texte') returning id into v_txt;
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_references (article_vente_id, article_reference_id) values (%L, %L)', v_ouv, v_ref),
                               'lien_article_compose');
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_references (article_vente_id, article_reference_id) values (%L, %L)', v_txt, v_ref),
                               'lien_article_texte');
  v_ref_off := public.creer_article_reference('Ancienne référence PR5 MARQA', 'sac', v_qui);
  update public.articles_reference set actif = false where id = v_ref_off;
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_references (article_vente_id, article_reference_id) values (%L, %L)', v_sans, v_ref_off),
                               'lien_reference_inactive');
  -- Une ligne retirée n'est pas regardée : la même, avec actif = false, est acceptée.
  insert into public.articles_vente_references (article_vente_id, article_reference_id, actif) values (v_sans, v_ref_off, false);
  -- Un article de type vide (non classé) est accepté.
  insert into public.articles_vente (libelle, unite) values ('Vis non classées PR5 MARQA', 'u') returning id into v_nc;
  insert into public.articles_vente_references (article_vente_id, article_reference_id) values (v_nc, v_ref) returning id into v_lien_nc;
  perform pg_temp.egal((select dernier_prix from public.v_prix_achat_article_vente where article_vente_id = v_nc), 55.00,
                       'DB5 : article non classé lié (conversion 1 : prix du sac)');
  -- Un article déjà lié qui passe en texte (permis par la base) disparaît des deux vues.
  update public.articles_vente set type = 'texte', unite = null, prix_achat = null where id = v_nc;
  perform pg_temp.egal((select count(*)::int from public.v_prix_achat_article_vente where article_vente_id = v_nc), 0, 'DB5 : article passé en texte, absent du résumé');
  perform pg_temp.egal((select count(*)::int from public.v_prix_achat_article_vente_lignes where article_vente_id = v_nc), 0, 'DB5 : article passé en texte, absent du détail');

  -- DB6 : depuis A, rien de B : un article ou une référence de B liés depuis A, refusés par la clé ; modifier un lien de B, 0 ligne.
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_references (article_vente_id, article_reference_id) values (%L, %L)',
                                      (select article_id from xb), v_ref), 'MESSAGE:violates foreign key constraint');
  perform pg_temp.doit_echouer(format('insert into public.articles_vente_references (article_vente_id, article_reference_id) values (%L, %L)',
                                      v_sans, (select ref_id from xb)), 'MESSAGE:violates foreign key constraint');
  update public.articles_vente_references set quantite_vente_par_reference = 99 where id = (select lien_id from xb);
  get diagnostics v_n = row_count;
  perform pg_temp.egal(v_n, 0, 'DB6 : lien de B modifié depuis A');
  perform pg_temp.doit_echouer(format('update public.articles_vente_references set espace_id = ''espace-b'' where id = %L', v_lien), 'espace_fige');

  -- DB7 : pas de suppression (sous la porte, ce sont les droits qui refusent).
  perform pg_temp.doit_echouer(format('delete from public.articles_vente_references where id = %L', v_lien), 'MESSAGE:permission denied');
  -- DB7 : le journal garde l'ajout et la modification ; par_ou et cree_par sont remplis par la base.
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'articles_vente_references'
                          and enregistrement_id = v_lien) >= 2, true, 'DB7 : journal du lien (ajout puis modification)');
  update public.articles_vente_references set par_ou = 'mcp' where id = v_lien;
  perform pg_temp.egal((select par_ou from public.articles_vente_references where id = v_lien), 'ecran', 'DB7 : par_ou rempli par la base');
  perform pg_temp.egal((select cree_par from public.articles_vente_references where id = v_lien), v_qui, 'DB7 : cree_par');

  -- DB8 : les arrondis du résumé. Un NOUVEL article, lié à la première référence de ciment par 3 : 55 € / 3 = 18,333… → 18,33 ;
  -- fiche à 18,33 → écart 0,00 % ; fiche à 18,00 → écart 1,83 %. `egal` compare des numeric : sans arrondi dans la vue, 18,333… ≠ 18,33.
  insert into public.articles_vente (libelle, unite, prix_achat) values ('Ciment par 3 PR5 MARQA', 'u', 18.33) returning id into v_nc;
  insert into public.articles_vente_references (article_vente_id, article_reference_id, quantite_vente_par_reference) values (v_nc, v_ref, 3);
  select * into v_res from public.v_prix_achat_article_vente where article_vente_id = v_nc;
  perform pg_temp.egal(v_res.dernier_prix, 18.33, 'DB8 : dernier prix arrondi au centime');
  perform pg_temp.egal(v_res.ecart_fiche_pct, 0.00, 'DB8 : écart avec une fiche à 18,33');
  -- 50 € (il y a 40 jours), 52 € et 55 € le sac, divisés par 3 : premier 16,67, moyenne 17,67, hausse de 50 à 55 € = 10,00 %.
  perform pg_temp.egal(v_res.premier_prix_6_mois, 16.67, 'DB8 : premier prix des 6 mois');
  perform pg_temp.egal(v_res.prix_moyen_6_mois, 17.67, 'DB8 : prix moyen des 6 mois');
  perform pg_temp.egal(v_res.variation_6_mois_pct, 10.00, 'DB8 : variation sur 6 mois');
  update public.articles_vente set prix_achat = 18.00 where id = v_nc;
  perform pg_temp.egal((select ecart_fiche_pct from public.v_prix_achat_article_vente where article_vente_id = v_nc), 1.83, 'DB8 : écart avec une fiche à 18,00');
  -- DB5 : un lien retiré dont la référence est désactivée ne se réactive pas.
  perform pg_temp.doit_echouer(format('update public.articles_vente_references set actif = true where article_vente_id = %L and article_reference_id = %L',
                                      v_sans, v_ref_off), 'lien_reference_inactive');

  create temp table xa as select v_a as article_id, v_lien as lien_id;
end $$;
grant select on xa to public;
reset role;

-- DB6 : le lien de B n'a pas bougé (lu dans l'espace B).
do $$ begin
  perform pg_temp.entrer('espace-b', 'bob@exemple.test');
  perform pg_temp.egal((select quantite_vente_par_reference from public.articles_vente_references where id = (select lien_id from xb)), 25::numeric,
                       'DB6 : lien de B intact');
end $$;

-- DB6 : sous les trois rôles, depuis A : aucune ligne de B, et bien les lignes de A (sinon le test ne prouverait rien).
do $$
declare v_role text; v_n int;
begin
  foreach v_role in array array['porte', 'robot_reflets', 'indicateurs'] loop
    execute format('set role %I', v_role);
    perform pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
    select count(*) into v_n from public.articles_vente_references t where t::text ~ 'MARQB' or t.id = (select lien_id from xb);
    perform pg_temp.egal(v_n, 0, 'DB6 : ' || v_role || ', table, rien de B');
    select count(*) into v_n from public.v_prix_achat_article_vente t where t::text ~ 'MARQB';
    perform pg_temp.egal(v_n, 0, 'DB6 : ' || v_role || ', résumé, rien de B');
    select count(*) into v_n from public.v_prix_achat_article_vente_lignes t where t::text ~ 'MARQB';
    perform pg_temp.egal(v_n, 0, 'DB6 : ' || v_role || ', détail, rien de B');
    select count(*) into v_n from public.articles_vente_references where id = (select lien_id from xa);
    perform pg_temp.egal(v_n, 1, 'DB6 : ' || v_role || ', voit le lien de A');
    select count(*) into v_n from public.v_prix_achat_article_vente where article_vente_id = (select article_id from xa) and dernier_prix = 2.20;
    perform pg_temp.egal(v_n, 1, 'DB6 : ' || v_role || ', voit le résumé de A');
    select count(*) into v_n from public.v_prix_achat_article_vente_lignes where article_vente_id = (select article_id from xa) and fournisseur ~ 'MARQA';
    perform pg_temp.egal(v_n, 4, 'DB6 : ' || v_role || ', voit le détail de A');
    execute 'reset role';
  end loop;
end $$;

-- DB1 : n8n (robot_reflets) et le Pilotage (indicateurs) lisent, mais n'écrivent pas.
do $$
declare v_role text;
begin
  foreach v_role in array array['robot_reflets', 'indicateurs'] loop
    execute format('set role %I', v_role);
    perform pg_temp.entrer('espace-a', 'n8n');
    perform pg_temp.doit_echouer(format('insert into public.articles_vente_references (article_vente_id, article_reference_id) values (%L, gen_random_uuid())',
                                        (select article_id from xa)), 'MESSAGE:permission denied');
    perform pg_temp.doit_echouer(format('update public.articles_vente_references set actif = false where id = %L', (select lien_id from xa)),
                                 'MESSAGE:permission denied');
    execute 'reset role';
  end loop;
end $$;

-- DB7 : même le compte d'administration ne supprime pas (déclencheur du socle), comme dans 04.
do $$ begin
  perform pg_temp.entrer('espace-a', 'admin@exemple.test');
  perform pg_temp.doit_echouer('delete from public.articles_vente_references', 'suppression_interdite');
  perform pg_temp.doit_echouer('truncate public.articles_vente_references', 'suppression_interdite');
end $$;
