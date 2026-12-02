-- 036 : la facture d'achat de TEST (Achats, A64 du 30/11/2026). Décision de Jérôme du 30/11/2026 : pas de second système ; la facture « d'essai » de la PR 830 (A41)
-- devient une facture de test du mode test de l'appli (un seul mot, « test »), et UNE FACTURE DE TEST NE COMPTE DANS AUCUN CHIFFRE.
-- Numéro : 035 et le test 37 sont ceux d'A75 (fusionnée le 30/11/2026, PR 858) ; 036 et le test 38 sont ceux d'A64.
--
-- Une facture est « de test » si (une seule règle, écrite ICI, dans la vue v_factures_test) :
--   - elle est marquée (colonne factures_identite.test, posée par marquer_test_facture), OU
--   - son fournisseur est un fournisseur de test (fournisseurs.essai de 027 : la case « Fournisseur de test » de la fiche). Le fournisseur de la facture
--     se trouve comme dans v_td_factures (006) : celui de son agence, sinon fournisseur_id, sinon le SIREN lu ; toujours dans le même espace.
--   Décision de Jérôme du 30/11/2026 (Q2 = oui) : cocher ou décocher la case d'un fournisseur vaut TOUT DE SUITE pour toutes ses factures (comme l'étiquette
--   ESSAI de la PR 830). Écart voulu avec « héritage à la création seulement » du cadrage du mode test (5.4). Aucune ligne n'est réécrite.
--
-- Ce que fait ce fichier :
--   1. factures_identite.test : booléen, FAUX par défaut (ajout instantané : aucune ligne réécrite).
--   2. La vue v_factures_test (security_invoker) : une ligne par facture de test : facture_id, marquee, par_fournisseur. Lue par l'écran et l'assistant.
--      Pourquoi une vue à part et pas une colonne de la vue factures : le rejeu des migrations recrée factures (004, 011) avec ses 33 colonnes, et
--      PostgreSQL refuse de retirer une colonne d'une vue. La vue factures n'est PAS touchée.
--   3. marquer_test_facture(facture, vrai ou faux, qui, qui_id) : la seule écriture de la colonne. Tous les statuts. Valeur déjà posée : rien d'écrit.
--      Démarquer la facture d'un fournisseur de test : refus test_par_fournisseur. Journal : action « modification » (liste fermée de 009), avant / après.
--      Une personne seulement (rôle porte) : jamais robot_reflets (n8n), indicateurs ni public. Droits reposés à CHAQUE passage (007 les redonne à tous au rejeu).
--   4. Le verrou : le déclencheur ac_test_garde refuse (test_reserve) toute écriture directe de la colonne (insert à vrai, update qui la change), pour tous
--      les rôles ; seule marquer_test_facture l'ouvre, le temps de SA mise à jour (réglage local app.test_par_fonction).
--   5. Le mode d'emploi : factures_identite.test « non » (phrase : par le menu de la facture).
--   6. Les vues de chiffres (recopiées de 006 À L'IDENTIQUE : mêmes colonnes, même ordre ; la seule condition ajoutée est marquée « -- 036 ») :
--      v_td_factures (racine de presque toutes les vues v_td_*, dont v_td_chantiers, v_td_fournisseurs_factures, v_td_prix_lignes et la future
--      v_td_articles_poids d'A75), v_prix_articles (donc les prix réels du Devis, 016), v_budget_chantiers (dans le ON : un chantier qui n'a que des
--      factures de test reste, à 0 €), v_delai_validation, v_depense_article_chantier, v_factures_par_mois ; v_td_ia_appels : est_test vrai aussi pour une
--      facture de test (le coût de l'IA reste compté) ; v_td_fournisseurs_agences, v_td_fournisseurs_fiches, v_td_prix_ponts : « et pas un fournisseur de test ».
--      La règle « nom qui commence par TEST » de 006 reste partout.
--   7. Laissées telles quelles (listes, contrôles anti-fraude et coûts d'IA, pas des chiffres d'achats ; les contrôles valent aussi pour un test) :
--      factures, v_cout_ia_par_facture, v_factures_detail, v_journal_decisions, fournisseurs_a_verifier, v_ibans_saisis_etat, v_factures_desaccords,
--      v_factures_doublons_possibles, v_factures_scans_apres_decision.
-- Refus : errcode P0001 et un code dans « detail » (le service des Achats le traduit en français, carte fermée).
-- Application sur la vraie base : UNE fois, avec le compte propriétaire des tables, en une transaction (psql -1, lock_timeout=5s), APRÈS 027 (et 034).
-- Rejouable. Tout rejeu des migrations va jusqu'à la DERNIÈRE (006 rejouée seule remet les vues sans l'exclusion des tests : 036 la repose).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.fournisseurs'::regclass and attname = 'essai' and not attisdropped) then
    raise exception '036 demande la migration 027 (fournisseurs.essai)';
  end if;
  if to_regclass('public.v_td_factures') is null then
    raise exception '036 demande la migration 006 (v_td_factures)';
  end if;
  if to_regprocedure('public.remplir_mode_emploi()') is null or to_regprocedure('public.journaliser_modification(text, uuid, text, text, uuid, jsonb, jsonb)') is null then
    raise exception '036 demande les migrations 001 et 013';
  end if;
end $$;

-- Les verrous d'abord (le journal en premier), la table des factures seulement à la 1re application.
do $$ begin
  lock table public.journal_modifications in access exclusive mode;
  if not exists (select 1 from pg_attribute where attrelid = 'public.factures_identite'::regclass and attname = 'test' and not attisdropped) then
    lock table public.factures_identite in share row exclusive mode;
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La colonne (faux par défaut : instantané, sans réécriture)
do $$ begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.factures_identite'::regclass and attname = 'test' and not attisdropped) then
    alter table public.factures_identite add column test boolean not null default false;
  end if;
end $$;

-- ------------------------------------------------------------------ 2. La règle : la vue des factures de test (une ligne par facture au plus : un SIREN par espace)
create or replace view public.v_factures_test with (security_invoker = true) as
 select i.id as facture_id,
    i.test as marquee,
    coalesce(fo.essai, fs.essai, false) as par_fournisseur
   from public.factures_identite i
     left join public.etablissements_fournisseur e on e.id = i.etablissement_id
     left join public.fournisseurs fo on fo.id = coalesce(e.fournisseur_id, i.fournisseur_id)
     left join public.fournisseurs fs on fs.siren = i.fournisseur_siren and fs.espace_id = i.espace_id and fo.id is null
  where i.test or coalesce(fo.essai, fs.essai, false);
-- Lue par l'écran et l'assistant (porte) ; robot_reflets et indicateurs lisent comme les autres vues. Les vues ne vont pas au registre (il ne cite que des tables).
revoke all on public.v_factures_test from public;
grant select on public.v_factures_test to porte, robot_reflets, indicateurs;

-- ------------------------------------------------------------------ 3. Marquer et démarquer : la seule écriture de la colonne
create or replace function public.marquer_test_facture(p_facture_id uuid, p_test boolean, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_avant boolean; v_par_fournisseur boolean;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Facture de test : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_test is null then
    raise exception 'Facture de test : « test » est vrai ou faux' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  -- La facture : verrouillée, visible dans CET espace (une facture d'un autre espace est invisible : introuvable). Tous les statuts.
  select i.test into v_avant from public.factures_identite i where i.id = p_facture_id for update;
  if not found then
    raise exception 'Facture introuvable : %', p_facture_id using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  -- Le fournisseur de test : lu dans la règle (v_factures_test), jamais réécrit ici.
  v_par_fournisseur := coalesce((select t.par_fournisseur from public.v_factures_test t where t.facture_id = p_facture_id), false);
  if not p_test and v_par_fournisseur then
    raise exception 'Cette facture est celle d''un fournisseur de test : elle reste une facture de test' using errcode = 'P0001', detail = 'test_par_fournisseur';
  end if;
  if v_avant = p_test then
    return;   -- déjà posé : rien d'écrit, pas de ligne de journal
  end if;
  perform set_config('app.test_par_fonction', 'oui', true);
  update public.factures_identite set test = p_test where id = p_facture_id;
  perform set_config('app.test_par_fonction', '', true);
  perform public.journaliser_modification('factures', p_facture_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('test', v_avant), jsonb_build_object('test', p_test));
end $$;

-- ------------------------------------------------------------------ 4. Le verrou : aucune écriture directe de la colonne
create or replace function public.test_facture_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if (tg_op = 'INSERT' and new.test) or (tg_op = 'UPDATE' and new.test is distinct from old.test) then
    if coalesce(current_setting('app.test_par_fonction', true), '') <> 'oui' then
      raise exception 'Une facture se marque « test » seulement par son menu (Marquer comme test)' using errcode = 'P0001', detail = 'test_reserve';
    end if;
  end if;
  return new;
end $$;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.factures_identite'::regclass and tgname = 'ac_test_garde') then
    create trigger ac_test_garde before insert or update of test on public.factures_identite for each row execute function public.test_facture_garde();
  end if;
end $$;

-- Droits : reposés à CHAQUE passage (007 redonne « exécuter » sur toutes les fonctions aux trois rôles quand les migrations se rejouent).
do $$ begin
  execute 'revoke all on function public.marquer_test_facture(uuid, boolean, text, uuid) from public, indicateurs, robot_reflets';
  execute 'grant execute on function public.marquer_test_facture(uuid, boolean, text, uuid) to porte';
  execute 'revoke all on function public.test_facture_garde() from public';
  execute 'grant execute on function public.test_facture_garde() to porte, robot_reflets';
end $$;

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 5. Le mode d'emploi (l'objet est la TABLE : la vue factures n'a pas cette colonne)
select public.remplir_mode_emploi();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
values ('factures_identite', 'test', 'saisi', 'non', 'Se change par le menu de la facture : Marquer comme test.', true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
  ecrit_a_la_main = true;

-- ------------------------------------------------------------------ 6. Les vues de chiffres : recopiées de 006, une condition ajoutée (« -- 036 »)
create or replace view public.v_td_factures WITH (security_invoker='true') AS
 SELECT f.id AS facture_id,
    COALESCE(NULLIF(btrim(f.fournisseur), ''::text), 'Fournisseur inconnu'::text) AS fournisseur,
    f.numero,
    f.chantier_id,
    COALESCE(c.nom, 'Sans chantier'::text) AS chantier,
    (f.chantier_id IS NULL) AS sans_chantier,
    c.client,
    f.type_document,
    (f.statut)::text AS statut,
        CASE (f.statut)::text
            WHEN 'a_valider'::text THEN 'À valider'::text
            WHEN 'acceptee'::text THEN 'Acceptée'::text
            WHEN 'refusee'::text THEN 'Refusée'::text
            ELSE (f.statut)::text
        END AS statut_fr,
        CASE
            WHEN (f.type_document = 'avoir'::text) THEN (- f.montant_ht)
            ELSE f.montant_ht
        END AS montant_ht,
        CASE
            WHEN (f.type_document = 'avoir'::text) THEN (- f.montant_ttc)
            ELSE f.montant_ttc
        END AS montant_ttc,
    f.date_facture,
    COALESCE(f.date_facture, ((f.created_at AT TIME ZONE 'Europe/Paris'::text))::date) AS date_ref,
    (date_trunc('month'::text, (COALESCE(f.date_facture, ((f.created_at AT TIME ZONE 'Europe/Paris'::text))::date))::timestamp with time zone))::date AS mois,
    ((f.created_at AT TIME ZONE 'Europe/Paris'::text))::date AS date_arrivee,
    f.created_at,
    f.date_decision,
    f.decide_par,
    f.motif_refus,
        CASE
            WHEN ((f.statut)::text = 'a_valider'::text) THEN 0
            ELSE COALESCE(j.nb_alertes, 0)
        END AS nb_alertes,
    f.acceptee_malgre_alerte,
    f.motif_acceptation,
    f.archivee_le,
    (f.archivee_le IS NOT NULL) AS archivee,
        CASE
            WHEN ((f.statut)::text = 'a_valider'::text) THEN (((now() AT TIME ZONE 'Europe/Paris'::text))::date - ((f.created_at AT TIME ZONE 'Europe/Paris'::text))::date)
            ELSE NULL::integer
        END AS jours_attente,
    (COALESCE(f.date_facture, ((f.created_at AT TIME ZONE 'Europe/Paris'::text))::date) > ((now() AT TIME ZONE 'Europe/Paris'::text))::date) AS date_future,
    COALESCE(NULLIF(btrim(fo.nom), ''::text), NULLIF(btrim(fs.nom), ''::text), NULLIF(btrim(f.fournisseur), ''::text), 'Fournisseur inconnu'::text) AS fournisseur_affiche,
    e.siret AS siret_agence
   FROM (((((public.factures f
     LEFT JOIN public.chantiers c ON ((c.id = f.chantier_id)))
     LEFT JOIN public.etablissements_fournisseur e ON ((e.id = f.etablissement_id)))
     LEFT JOIN public.fournisseurs fo ON ((fo.id = COALESCE(e.fournisseur_id, f.fournisseur_id))))
     LEFT JOIN public.fournisseurs fs ON (((fs.siren = f.fournisseur_siren) AND (fo.id IS NULL))))
     LEFT JOIN LATERAL ( SELECT (array_agg(
                CASE
                    WHEN (jsonb_typeof(jd.alertes) = 'array'::text) THEN jsonb_array_length(jd.alertes)
                    ELSE 0
                END ORDER BY jd.decide_le DESC, jd.id DESC))[1] AS nb_alertes
           FROM public.journal_decisions jd
          WHERE ((jd.facture_id = f.id) AND (jd.decision = ANY (ARRAY['accepter'::text, 'refuser'::text])))) j ON (true))
  WHERE ((COALESCE(btrim(f.fournisseur), ''::text) !~~* 'TEST%'::text) AND (COALESCE(btrim(fo.nom), ''::text) !~~* 'TEST%'::text) AND (COALESCE(btrim(fs.nom), ''::text) !~~* 'TEST%'::text)
    AND (NOT (EXISTS ( SELECT 1 FROM public.v_factures_test t WHERE (t.facture_id = f.id)))));  -- 036 : hors des factures de test

create or replace view public.v_prix_articles WITH (security_invoker='true') AS
 SELECT l.id AS ligne_id,
    f.id AS facture_id,
    COALESCE(f.date_facture, ((f.created_at AT TIME ZONE 'Europe/Paris'::text))::date) AS date_prix,
    af.fournisseur_id,
    fo.nom AS fournisseur,
    e.id AS etablissement_id,
    e.nom_agence,
    e.ville,
    f.chantier_id,
    c.nom AS chantier,
    af.id AS article_fournisseur_id,
    af.reference AS reference_fournisseur,
    af.designation AS designation_fournisseur,
    COALESCE(ar.id, af.id) AS article_reference_id,
    COALESCE(ar.nom, af.designation) AS article_reference,
    COALESCE(ar.unite_reference, af.unite) AS unite_reference,
    COALESCE(r.coefficient, (1)::numeric) AS coefficient,
    l.quantite,
    l.montant_ht,
    (l.montant_ht / NULLIF(l.quantite, (0)::numeric)) AS prix_unite_fournisseur,
    ((l.montant_ht / NULLIF(l.quantite, (0)::numeric)) * COALESCE(r.coefficient, (1)::numeric)) AS prix_unite_reference,
    (l.quantite / COALESCE(r.coefficient, (1)::numeric)) AS quantite_unite_reference,
    (r.article_fournisseur_id IS NOT NULL) AS rapproche
   FROM ((((((((public.lignes_facture l
     JOIN public.factures f ON (((f.id = l.facture_id) AND (f.statut = 'acceptee'::public.statut_facture) AND (f.type_document = 'facture'::text)
       AND (NOT (EXISTS ( SELECT 1 FROM public.v_factures_test t WHERE (t.facture_id = f.id)))))))  -- 036
     JOIN public.articles_fournisseur af ON ((af.id = l.article_fournisseur_id)))
     LEFT JOIN public.rapprochements_articles r ON (((r.article_fournisseur_id = af.id) AND (r.valide_le IS NOT NULL))))
     LEFT JOIN public.articles_reference ar ON ((ar.id = r.article_reference_id)))
     JOIN public.fournisseurs fo ON ((fo.id = af.fournisseur_id)))
     LEFT JOIN public.etablissements_fournisseur e0 ON ((e0.id = f.etablissement_id)))
     LEFT JOIN public.etablissements_fournisseur e ON ((e.id = COALESCE(e0.fusionne_dans, f.etablissement_id))))
     LEFT JOIN public.chantiers c ON ((c.id = f.chantier_id)))
  WHERE ((l.quantite > (0)::numeric) AND (l.montant_ht IS NOT NULL));

create or replace view public.v_budget_chantiers WITH (security_invoker='true') AS
 SELECT c.id AS chantier_id,
    c.nom AS chantier,
    c.client,
    c.statut,
    c.budget_ht,
    COALESCE(sum(
        CASE
            WHEN (f.type_document = 'avoir'::text) THEN (- f.montant_ht)
            ELSE f.montant_ht
        END) FILTER (WHERE (f.statut = 'acceptee'::public.statut_facture)), (0)::numeric) AS engage_ht,
    COALESCE(sum(
        CASE
            WHEN (f.type_document = 'avoir'::text) THEN (- f.montant_ht)
            ELSE f.montant_ht
        END) FILTER (WHERE (f.statut = 'a_valider'::public.statut_facture)), (0)::numeric) AS en_attente_ht,
    (c.budget_ht - COALESCE(sum(
        CASE
            WHEN (f.type_document = 'avoir'::text) THEN (- f.montant_ht)
            ELSE f.montant_ht
        END) FILTER (WHERE (f.statut = 'acceptee'::public.statut_facture)), (0)::numeric)) AS reste_ht,
        CASE
            WHEN (c.budget_ht > (0)::numeric) THEN round((((100)::numeric * COALESCE(sum(
            CASE
                WHEN (f.type_document = 'avoir'::text) THEN (- f.montant_ht)
                ELSE f.montant_ht
            END) FILTER (WHERE (f.statut = 'acceptee'::public.statut_facture)), (0)::numeric)) / c.budget_ht), 1)
            ELSE NULL::numeric
        END AS pct_budget_consomme
   FROM (public.chantiers c
     LEFT JOIN public.factures f ON (((f.chantier_id = c.id) AND (NOT (EXISTS ( SELECT 1 FROM public.v_factures_test t WHERE (t.facture_id = f.id)))))))  -- 036 : dans le ON, jamais dans un WHERE
  GROUP BY c.id;

create or replace view public.v_delai_validation WITH (security_invoker='true') AS
 SELECT id,
    fournisseur,
    statut,
    created_at,
    date_decision,
    round((EXTRACT(epoch FROM (date_decision - created_at)) / (3600)::numeric), 1) AS heures_avant_decision
   FROM public.factures
  WHERE ((date_decision IS NOT NULL) AND (NOT (EXISTS ( SELECT 1 FROM public.v_factures_test t WHERE (t.facture_id = factures.id)))));  -- 036

create or replace view public.v_depense_article_chantier WITH (security_invoker='true') AS
 SELECT f.chantier_id,
    c.nom AS chantier,
    ar.id AS article_reference_id,
    ar.nom AS article_reference,
        CASE
            WHEN (ar.id IS NULL) THEN af.id
            ELSE NULL::uuid
        END AS article_fournisseur_id,
        CASE
            WHEN (ar.id IS NULL) THEN af.designation
            ELSE NULL::text
        END AS designation_fournisseur,
    count(*) AS nb_lignes,
    sum(
        CASE
            WHEN (f.type_document = 'avoir'::text) THEN ((- l.montant_ht) * COALESCE(NULLIF(sign(f.lignes_somme_ht), (0)::numeric), (1)::numeric))
            ELSE l.montant_ht
        END) AS depense_ht,
    sum(
        CASE
            WHEN (ar.id IS NULL) THEN NULL::numeric
            WHEN (f.type_document = 'avoir'::text) THEN ((- (l.quantite / r.coefficient)) * COALESCE(NULLIF(sign(f.lignes_somme_ht), (0)::numeric), (1)::numeric))
            ELSE (l.quantite / r.coefficient)
        END) AS quantite_unite_reference
   FROM (((((public.lignes_facture l
     JOIN public.factures f ON (((f.id = l.facture_id) AND (f.statut = 'acceptee'::public.statut_facture) AND (NOT (EXISTS ( SELECT 1 FROM public.v_factures_test t WHERE (t.facture_id = f.id)))))))  -- 036
     LEFT JOIN public.chantiers c ON ((c.id = f.chantier_id)))
     LEFT JOIN public.articles_fournisseur af ON ((af.id = l.article_fournisseur_id)))
     LEFT JOIN public.rapprochements_articles r ON (((r.article_fournisseur_id = af.id) AND (r.valide_le IS NOT NULL))))
     LEFT JOIN public.articles_reference ar ON ((ar.id = r.article_reference_id)))
  GROUP BY f.chantier_id, c.nom, ar.id, ar.nom,
        CASE
            WHEN (ar.id IS NULL) THEN af.id
            ELSE NULL::uuid
        END,
        CASE
            WHEN (ar.id IS NULL) THEN af.designation
            ELSE NULL::text
        END;

create or replace view public.v_factures_par_mois WITH (security_invoker='true') AS
 SELECT (date_trunc('month'::text, (COALESCE(date_facture, ((created_at AT TIME ZONE 'Europe/Paris'::text))::date))::timestamp with time zone))::date AS mois,
    statut,
    count(*) AS nb_factures,
    COALESCE(sum(
        CASE
            WHEN (type_document = 'avoir'::text) THEN (- montant_ht)
            ELSE montant_ht
        END), (0)::numeric) AS total_ht,
    COALESCE(sum(
        CASE
            WHEN (type_document = 'avoir'::text) THEN (- montant_ttc)
            ELSE montant_ttc
        END), (0)::numeric) AS total_ttc
   FROM public.factures
  WHERE (NOT (EXISTS ( SELECT 1 FROM public.v_factures_test t WHERE (t.facture_id = factures.id))))  -- 036
  GROUP BY ((date_trunc('month'::text, (COALESCE(date_facture, ((created_at AT TIME ZONE 'Europe/Paris'::text))::date))::timestamp with time zone))::date), statut;

create or replace view public.v_td_fournisseurs_agences WITH (security_invoker='true') AS
 SELECT e.id AS etablissement_id,
    e.fournisseur_id,
    e.nom_agence,
    e.ville,
    e.siret
   FROM (public.etablissements_fournisseur e
     JOIN public.fournisseurs fo ON ((fo.id = e.fournisseur_id)))
  WHERE ((e.fusionne_dans IS NULL) AND (btrim(fo.nom) !~~* 'TEST%'::text) AND (NOT fo.essai));  -- 036

create or replace view public.v_td_fournisseurs_fiches WITH (security_invoker='true') AS
 SELECT id AS fournisseur_id,
    btrim(nom) AS fournisseur,
    siren,
    (( SELECT count(*) AS count
           FROM public.etablissements_fournisseur e
          WHERE ((e.fournisseur_id = fo.id) AND (e.fusionne_dans IS NULL))))::integer AS nb_agences
   FROM public.fournisseurs fo
  WHERE ((btrim(nom) !~~* 'TEST%'::text) AND (NOT fo.essai));  -- 036

create or replace view public.v_td_ia_appels WITH (security_invoker='true') AS
 SELECT c.id AS appel_id,
    c.cree_le,
    ((c.cree_le AT TIME ZONE 'Europe/Paris'::text))::date AS jour,
    (date_trunc('month'::text, (c.cree_le AT TIME ZONE 'Europe/Paris'::text)))::date AS mois,
    c.workflow,
    c.etape,
    COALESCE(NULLIF(btrim(c.modele), ''::text), 'Modèle inconnu'::text) AS modele,
    COALESCE(NULLIF(btrim(c.hebergeur), ''::text), 'Hébergeur inconnu'::text) AS hebergeur,
    COALESCE(c.declencheur, 'inconnu'::text) AS declencheur,
        CASE COALESCE(c.declencheur, 'inconnu'::text)
            WHEN 'courriel'::text THEN 'Courriel'::text
            WHEN 'webhook'::text THEN 'Webhook'::text
            WHEN 'manuel'::text THEN 'Manuel'::text
            WHEN 'planifie'::text THEN 'Planifié'::text
            ELSE 'Non renseigné'::text
        END AS declencheur_fr,
    c.jetons_entree,
    c.jetons_sortie,
    (COALESCE(c.jetons_entree, 0) + COALESCE(c.jetons_sortie, 0)) AS jetons,
    c.cout_eur,
    f.id AS facture_id,
    (f.id IS NOT NULL) AS avec_facture,
        CASE
            WHEN (f.id IS NOT NULL) THEN COALESCE(NULLIF(btrim(f.fournisseur), ''::text), 'Fournisseur inconnu'::text)
            ELSE NULL::text
        END AS fournisseur,
    f.numero,
    (f.statut)::text AS statut,
    ((f.id IS NOT NULL) AND ((COALESCE(btrim(f.fournisseur), ''::text) ~~* 'TEST%'::text)
        OR (EXISTS ( SELECT 1 FROM public.v_factures_test t WHERE (t.facture_id = f.id))))) AS est_test  -- 036
   FROM (public.couts_ia c
     LEFT JOIN public.factures f ON ((f.email_message_id = c.cle_fiche)));

create or replace view public.v_td_prix_ponts WITH (security_invoker='true') AS
 WITH cibles AS (
         SELECT a.fournisseur_id,
            a.designation_normalisee,
            a.unite_normalisee,
            (array_agg(a.id))[1] AS cible_id
           FROM public.articles_fournisseur a
          WHERE (a.reference_normalisee IS NOT NULL)
          GROUP BY a.fournisseur_id, a.designation_normalisee, a.unite_normalisee
         HAVING (count(*) = 1)
        )
 SELECT s.id AS article_source_id,
    c.id AS article_cible_id,
    s.fournisseur_id,
    fo.nom AS fournisseur,
    s.designation,
    s.unite,
    s.unite_normalisee,
    c.reference AS reference_cible,
    'Même fournisseur, même désignation, même unité : article sans référence relié au seul article avec référence'::text AS motif,
    'automatique'::text AS origine,
    (rc.article_fournisseur_id IS NOT NULL) AS cible_rapprochee,
    (rs.article_fournisseur_id IS NOT NULL) AS source_rapprochee,
    ((rc.article_fournisseur_id IS NOT NULL) AND (rs.article_fournisseur_id IS NULL)) AS applique,
    rc.article_reference_id,
    ar.nom AS libelle_reference,
    ar.unite_reference,
    rc.coefficient
   FROM ((((((public.articles_fournisseur s
     JOIN cibles k ON (((k.fournisseur_id = s.fournisseur_id) AND (k.designation_normalisee = s.designation_normalisee) AND (NOT (k.unite_normalisee IS DISTINCT FROM s.unite_normalisee)))))
     JOIN public.articles_fournisseur c ON ((c.id = k.cible_id)))
     JOIN public.fournisseurs fo ON ((fo.id = s.fournisseur_id)))
     LEFT JOIN public.rapprochements_articles rc ON (((rc.article_fournisseur_id = c.id) AND (rc.valide_le IS NOT NULL))))
     LEFT JOIN public.rapprochements_articles rs ON (((rs.article_fournisseur_id = s.id) AND (rs.valide_le IS NOT NULL))))
     LEFT JOIN public.articles_reference ar ON ((ar.id = rc.article_reference_id)))
  WHERE ((s.reference_normalisee IS NULL) AND (s.designation_normalisee <> ''::text) AND (COALESCE(btrim(fo.nom), ''::text) !~~* 'TEST%'::text) AND (NOT fo.essai));  -- 036

select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
