-- 155 : UNE FACTURE REJETÉE NE DONNE PLUS D'ALERTE DE PRIX (R2, 22/12/2026). PAS ENCORE INSTALLÉE.
-- Décision du propriétaire (22/12/2026) : « Facture rejetée : plus d'alerte « prix plus cher que d'habitude », plus de négociation ni contestation de prix ouvrable ;
-- celles déjà ouvertes restent comme elles sont. » Rejetée = statut 'refusee'.
-- Modifie des données existantes : NON (aucune ligne écrite, aucune table ni colonne ; une vue et trois fonctions redéfinies, mêmes colonnes, mêmes signatures).
--
-- Ce que fait ce fichier :
--   1. v_lignes_prix_reference : le texte de 052 AVEC la retouche de 073 (reference_utile(…) aux trois endroits où 052 écrit normaliser_reference(l.reference_fournisseur)), et DEUX
--      changements seulement : les factures rejetées ne sont plus lues (« vf.statut in ('a_valider', 'acceptee') ») ; la comparaison « à toute date » ne vaut plus que pour une facture
--      « à valider ». La ligne est RETIRÉE (et non rendue avec un écart vide) : cette vue ne contient que des dépassements, tout ce qu'elle rend sonne. La ligne de la facture, elle,
--      reste affichée sur la fiche (elle vient d'une autre table). Rejet annulé : l'alerte revient d'elle-même (la vue est calculée à chaque lecture).
--   2. mettre_a_negocier_ligne (052), contester_prix_ligne et accepter_prix_ligne (051) : corps MOT POUR MOT, un seul refus de plus (« 155 »), juste après ligne_introuvable :
--      facture_rejetee. Sans lui la base refuserait déjà (pas_de_depassement), mais avec une phrase fausse. Pas de verrou ajouté : si le rejet arrive entre ce contrôle et la lecture
--      de la vue, la base répond pas_de_depassement et n'écrit rien.
-- Ce qu'il ne touche PAS : les négociations et contestations déjà ouvertes (leurs portes, contact, note et résultat, ne lisent pas la vue) ; un prix accepté AVANT le rejet reste le
-- prix de référence ; v_avoirs_envisageables (066, elle écarte déjà les rejetées) ; 113.
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 004, 051, 052, 073 et 113 (garde ci-dessous : erreur claire, rien n'est changé). Le code marche sans elle (comportement d'avant, sans erreur). Fonctions du serveur
--       d'abord (elles connaissent la phrase du refus), puis 155.
--   (2) PIÈGE DU REJEU : après tout rejeu de 051, 052 ou 073, ou de scripts/052-revenir.sql : REJOUER 155 (avec 073 AVANT 155 si c'est 051 ou 052). Après un rejeu de 007 (qui
--       redonne les fonctions à tous les rôles) : rejouer 155, comme 051 et 052. scripts/073-revenir.sql garde reference_utile : 155 et 155-revenir restent valables après lui.
--   (3) Comptages avant / après : scripts/155-comptage.sql (seules les lignes « refusee » de la vue passent à 0). Retour arrière : scripts/155-revenir.sql.
-- Absent chez les clients de la plateforme (pas de base de données) : ligne dans .github/A-FAIRE.md.
-- Rejouable. Prouvée par le test 155_rejetee_hors_prix_reference.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_lignes_prix_reference') is null or to_regprocedure('public.contester_prix_ligne(uuid, numeric, text, uuid)') is null
     or to_regprocedure('public.accepter_prix_ligne(uuid, numeric, text, uuid)') is null then
    raise exception '155 demande la migration 051 (v_lignes_prix_reference, contester_prix_ligne, accepter_prix_ligne) : installer 051 d''abord';
  end if;
  if to_regprocedure('public.mettre_a_negocier_ligne(uuid, numeric, text, uuid)') is null then
    raise exception '155 demande la migration 052 (mettre_a_negocier_ligne) : installer 052 d''abord';
  end if;
  if to_regprocedure('public.statut_de_facture(uuid)') is null then
    raise exception '155 demande la migration 004 (statut_de_facture) : installer 004 d''abord';
  end if;
  if to_regprocedure('public.reference_utile(uuid, text, text)') is null then
    raise exception '155 demande la migration 073 (reference_utile) : installer 073 d''abord';
  end if;
  if to_regprocedure('public.rejeter_facture(uuid, text, text, uuid, text, text, uuid)') is null then
    raise exception '155 demande la migration 113 (rejeter_facture) : installer 113 d''abord';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les lignes de facture au-dessus du prix de référence (052 + 073 mot pour mot, deux retouches)
create or replace view public.v_lignes_prix_reference with (security_invoker = true) as
with ponts as materialized (
  select p0.article_source_id, p0.article_reference_id, p0.coefficient
    from public.v_td_prix_ponts p0
   where p0.applique
), ref as materialized (
  select p.article_fournisseur_id, p.decision_id, p.resultat_id, p.genre, p.prix_reference, p.fixe_le, p.fixe_par, p.date_fin, p.article_reference_id,
         p.coefficient_decision, p.date_reference
    from public.v_prix_reference p
), lignes as (
  select l.id as ligne_id, vf.facture_id, l."position", vf.numero, vf.date_ref as date_facture, vf.statut as statut_facture,
         coalesce(l.article_fournisseur_id, ab.id) as article_fournisseur_id, l.quantite, l.montant_ht
    from public.v_td_factures vf
    cross join lateral (select i.fournisseur_siren from public.factures_identite i where i.id = vf.facture_id offset 0) f
    cross join lateral (select l0.id, l0."position", l0.article_fournisseur_id, l0.reference_fournisseur, l0.designation_normalisee, l0.unite_normalisee,
                               l0.quantite, l0.montant_ht
                          from public.lignes_facture l0
                         where l0.facture_id = vf.facture_id and l0.quantite > 0 and l0.montant_ht > 0 offset 0) l
    left join public.fournisseurs fs on fs.siren = f.fournisseur_siren and l.article_fournisseur_id is null
    left join lateral (select a.id
                         from public.articles_fournisseur a
                        where a.fournisseur_id = fs.id
                          and ((public.reference_utile(fs.id, l.reference_fournisseur, l.designation_normalisee) is not null
                                and a.reference_normalisee = public.reference_utile(fs.id, l.reference_fournisseur, l.designation_normalisee))
                               or (public.reference_utile(fs.id, l.reference_fournisseur, l.designation_normalisee) is null and a.reference_normalisee is null
                                   and a.designation_normalisee = l.designation_normalisee and a.unite_normalisee = l.unite_normalisee))
                        order by a.id
                        limit 1) ab on l.article_fournisseur_id is null
   where vf.type_document = 'facture' and vf.statut in ('a_valider', 'acceptee') and not vf.date_future
), chiffres as (
  select x.ligne_id, x.facture_id, x."position", x.numero, x.date_facture, x.statut_facture, x.article_fournisseur_id,
         p.decision_id, p.resultat_id, p.genre, p.prix_reference, p.fixe_le, p.fixe_par, p.date_fin, p.article_reference_id, p.coefficient_decision,
         case when p.article_reference_id is not null and p.coefficient_decision is not null
              then x.montant_ht / x.quantite * p.coefficient_decision else x.montant_ht / x.quantite end as prix_facture,
         case when p.article_reference_id is not null and p.coefficient_decision is not null
              then x.quantite / p.coefficient_decision else x.quantite end as quantite_facturee
    from lignes x
    join ref p on p.article_fournisseur_id = x.article_fournisseur_id
    left join lateral (select r0.article_fournisseur_id, r0.article_reference_id, r0.coefficient
                         from public.rapprochements_articles r0
                        where r0.article_fournisseur_id = x.article_fournisseur_id and r0.valide_le is not null offset 0) rv on true
    left join ponts po on po.article_source_id = x.article_fournisseur_id and rv.article_fournisseur_id is null
   where (x.statut_facture = 'a_valider'
          or x.date_facture > p.date_reference
          or (p.genre = 'accepte' and x.date_facture = p.date_reference
              and round(p.prix_reference, 6) = (select min(round(case when t.prix_unite_reference > 0 then t.prix_unite_reference else t.prix_net end, 6))
                                                  from public.v_td_prix_lignes t
                                                 where t.article_fournisseur_id = x.article_fournisseur_id and t.date_prix = x.date_facture)))
     and coalesce(rv.article_reference_id, po.article_reference_id) is not distinct from p.article_reference_id
     and coalesce(rv.coefficient, po.coefficient) is not distinct from p.coefficient_decision
)
select c.ligne_id, c.facture_id, c."position", c.numero, c.date_facture, c.statut_facture, c.article_fournisseur_id,
       af.fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur, af.designation, af.reference as reference_fournisseur,
       case when c.article_reference_id is not null and c.coefficient_decision is not null then coalesce(nullif(btrim(ar.unite_reference), ''), af.unite)
            else af.unite end as unite_prix,
       c.decision_id, c.resultat_id, c.genre, c.prix_reference, c.fixe_le, c.fixe_par, c.date_fin,
       c.prix_facture, c.quantite_facturee,
       round(c.prix_facture - c.prix_reference, 4) as ecart_unitaire,
       round((c.prix_facture - c.prix_reference) * c.quantite_facturee, 2) as ecart_montant,
       round(100 * (c.prix_facture - c.prix_reference) / c.prix_reference, 2) as ecart_pct
  from chiffres c
  join public.articles_fournisseur af on af.id = c.article_fournisseur_id
  left join public.fournisseurs fo on fo.id = af.fournisseur_id
  left join public.articles_reference ar on ar.id = c.article_reference_id
 where round(c.prix_facture, 2) > round(c.prix_reference, 2);

-- ------------------------------------------------------------------ 2. Les trois gestes (corps de 051 et 052 mot pour mot, plus le refus « 155 »)
-- 2.1 « À négocier ». Refus (P0001, detail), dans l'ordre : qui_obligatoire ; ligne_introuvable ; facture_rejetee (155) ; pas_de_depassement ; (verrou de l'article, puis relecture) ;
-- prix_change. Une négociation déjà ouverte depuis cette facture n'est pas touchée, mais un second clic est refusé lui aussi.
create or replace function public.mettre_a_negocier_ligne(p_ligne_id uuid, p_prix_vu numeric, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_facture uuid; v_x record; v_d public.decisions_hausses%rowtype; v_id uuid; v_date date; v_quantite numeric; v_ecart numeric; v_prix numeric; v_garde uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'À négocier : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  select l.facture_id into v_facture from public.lignes_facture_lues l where l.id = p_ligne_id and l.archive_le is null;
  if not found then
    raise exception 'Ligne de facture introuvable' using errcode = 'P0001', detail = 'ligne_introuvable';
  end if;
  -- 155 : une facture rejetée n'ouvre ni négociation, ni contestation, ni nouveau prix de référence.
  if public.statut_de_facture(v_facture) = 'refusee' then
    raise exception 'Cette facture est rejetée' using errcode = 'P0001', detail = 'facture_rejetee';
  end if;
  select x.* into v_x from public.v_lignes_prix_reference x where x.facture_id = v_facture and x.ligne_id = p_ligne_id;
  if not found then
    raise exception 'Cette ligne n''est pas au-dessus du prix de référence' using errcode = 'P0001', detail = 'pas_de_depassement';
  end if;
  -- Le verrou de decider_hausse (deux décisions du même article passent l'une après l'autre), puis la ligne RELUE sous le verrou.
  perform pg_advisory_xact_lock(hashtextextended('hausse:' || public.espace_obligatoire() || ':' || v_x.article_fournisseur_id::text, 0));
  select x.* into v_x from public.v_lignes_prix_reference x where x.facture_id = v_facture and x.ligne_id = p_ligne_id;
  if not found then
    raise exception 'Cette ligne n''est pas au-dessus du prix de référence' using errcode = 'P0001', detail = 'pas_de_depassement';
  end if;
  if p_prix_vu is null or abs(round(v_x.prix_facture, 4) - round(p_prix_vu, 4)) > 0.0001 then
    raise exception 'Le prix a changé depuis l''affichage' using errcode = 'P0001', detail = 'prix_change';
  end if;
  select d.* into v_d from public.decisions_hausses d where d.id = v_x.decision_id and d.archive_le is null for update;
  if not found then
    raise exception 'Cette ligne n''est pas au-dessus du prix de référence' using errcode = 'P0001', detail = 'pas_de_depassement';
  end if;
  if v_d.decision = 'a_negocier'
     and (v_d.facture_origine_id is not distinct from v_facture
          or not exists (select 1 from public.resultats_decisions r where r.decision_id = v_d.id and r.archive_le is null)) then
    return v_d.id;   -- déjà à négocier (double clic, autre facture du même article, ou second clic sur la même facture) : rien d'écrit
  end if;
  -- Toutes les lignes de CET article au-dessus du prix, sur CETTE facture (une seule le plus souvent).
  select sum(x.quantite_facturee), sum(x.ecart_montant), max(x.prix_facture) into v_quantite, v_ecart, v_prix
    from public.v_lignes_prix_reference x
   where x.facture_id = v_facture and x.article_fournisseur_id = v_x.article_fournisseur_id;
  -- La date du prix vu : celle de la facture, jamais plus tôt que la date du prix de référence (lue AVANT l'archivage).
  select greatest(v_x.date_facture, p.date_reference) into v_date from public.v_prix_reference p where p.decision_id = v_d.id;
  v_date := coalesce(v_date, v_x.date_facture);
  if v_prix is null or v_quantite is null or v_ecart is null then
    raise exception 'Cette ligne n''est pas au-dessus du prix de référence' using errcode = 'P0001', detail = 'pas_de_depassement';
  end if;
  v_garde := public.porteur_reference(v_d.id);
  perform set_config('app.archivage_hausse', v_d.id::text, true);
  update public.decisions_hausses set archive_le = now() where id = v_d.id;
  perform set_config('app.archivage_hausse', '', true);
  perform public.journaliser_modification('decisions_hausses', v_d.id, 'archiver', p_qui, p_qui_id, to_jsonb(v_d),
    jsonb_build_object('raison', 'à négocier depuis une facture'));
  perform set_config('app.hausse_par_fonction', 'oui', true);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, article_reference_id, coefficient_decision,
                                        decide_par, decide_par_id, remplace_id, reference_gardee_decision_id, facture_origine_id, ligne_origine_id,
                                        prix_facture_origine, quantite_origine, ecart_demande)
  values (v_d.article_fournisseur_id, 'a_negocier', v_prix, v_date, v_d.article_reference_id, v_d.coefficient_decision,
          btrim(p_qui), p_qui_id, v_d.id, v_garde, v_facture, p_ligne_id, v_prix, v_quantite, v_ecart)
  returning id into v_id;
  perform set_config('app.hausse_par_fonction', '', true);
  perform public.journaliser_modification('decisions_hausses', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('article_fournisseur_id', v_d.article_fournisseur_id, 'decision', 'a_negocier', 'prix_decision', v_prix, 'date_prix_decision', v_date,
                       'facture_id', v_facture, 'ligne_id', p_ligne_id, 'prix_reference_avant', v_x.prix_reference, 'quantite', v_quantite,
                       'ecart_demande', v_ecart, 'reference_gardee_decision_id', v_garde, 'remplace_id', v_d.id));
  return v_id;
end $$;

-- 2.2 « Contester ». Refus, dans l'ordre : qui_obligatoire ; ligne_introuvable ; facture_rejetee (155) ; (verrou) ; pas_de_depassement ; pas_negocie ; prix_change.
create or replace function public.contester_prix_ligne(p_ligne_id uuid, p_prix_vu numeric, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_facture uuid; v_x record; v_id uuid; v_quantite numeric; v_montant numeric; v_prix numeric;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Contestation : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  select l.facture_id into v_facture from public.lignes_facture_lues l where l.id = p_ligne_id and l.archive_le is null;
  if not found then
    raise exception 'Ligne de facture introuvable' using errcode = 'P0001', detail = 'ligne_introuvable';
  end if;
  -- 155 : une facture rejetée n'ouvre ni négociation, ni contestation, ni nouveau prix de référence.
  if public.statut_de_facture(v_facture) = 'refusee' then
    raise exception 'Cette facture est rejetée' using errcode = 'P0001', detail = 'facture_rejetee';
  end if;
  -- Deux contestations de la même facture passent l'une après l'autre.
  perform pg_advisory_xact_lock(hashtextextended('contestation:' || public.espace_obligatoire() || ':' || v_facture::text, 0));
  select x.* into v_x from public.v_lignes_prix_reference x where x.facture_id = v_facture and x.ligne_id = p_ligne_id;
  if not found then
    raise exception 'Cette ligne n''est pas au-dessus du prix de référence' using errcode = 'P0001', detail = 'pas_de_depassement';
  end if;
  if v_x.genre <> 'negocie' then
    raise exception 'Le prix de référence est un prix accepté : on ne conteste qu''un prix négocié' using errcode = 'P0001', detail = 'pas_negocie';
  end if;
  if p_prix_vu is null or abs(round(v_x.prix_facture, 4) - round(p_prix_vu, 4)) > 0.0001 then
    raise exception 'Le prix a changé depuis l''affichage' using errcode = 'P0001', detail = 'prix_change';
  end if;
  select c.id into v_id from public.contestations c where c.facture_id = v_facture and c.article_fournisseur_id = v_x.article_fournisseur_id;
  if found then
    return v_id;   -- double clic, ou lignes relues entre-temps : rien d'écrit
  end if;
  -- Toutes les lignes de CET article au-dessus du prix, sur CETTE facture (une seule le plus souvent).
  select sum(x.quantite_facturee), sum(x.ecart_montant), max(x.prix_facture) into v_quantite, v_montant, v_prix
    from public.v_lignes_prix_reference x
   where x.facture_id = v_facture and x.article_fournisseur_id = v_x.article_fournisseur_id;
  perform set_config('app.contestation_par_fonction', 'oui', true);
  insert into public.contestations (ligne_id, facture_id, article_fournisseur_id, resultat_decision_id, prix_negocie, prix_facture, quantite, montant_demande,
                                    conteste_par, conteste_par_id)
  values (p_ligne_id, v_facture, v_x.article_fournisseur_id, v_x.resultat_id, v_x.prix_reference, v_prix, v_quantite, v_montant,
          btrim(p_qui), p_qui_id)
  returning id into v_id;
  perform set_config('app.contestation_par_fonction', '', true);
  perform public.journaliser_modification('contestations', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('ligne_id', p_ligne_id, 'facture_id', v_facture, 'article_fournisseur_id', v_x.article_fournisseur_id,
                       'resultat_decision_id', v_x.resultat_id, 'prix_negocie', v_x.prix_reference, 'prix_facture', v_prix,
                       'quantite', v_quantite, 'montant_demande', v_montant));
  return v_id;
end $$;

-- 2.3 « Accepter le nouveau prix ». Refus, dans l'ordre : qui_obligatoire ; ligne_introuvable ; facture_rejetee (155) ; pas_de_depassement ; (verrou de l'article, puis relecture) ;
-- prix_change. Si la facture est rejetée ENSUITE, la décision reste (le prix accepté reste le prix de référence).
create or replace function public.accepter_prix_ligne(p_ligne_id uuid, p_prix_vu numeric, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_facture uuid; v_x record; v_d public.decisions_hausses%rowtype; v_id uuid; v_date date;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Prix accepté : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  select l.facture_id into v_facture from public.lignes_facture_lues l where l.id = p_ligne_id and l.archive_le is null;
  if not found then
    raise exception 'Ligne de facture introuvable' using errcode = 'P0001', detail = 'ligne_introuvable';
  end if;
  -- 155 : une facture rejetée n'ouvre ni négociation, ni contestation, ni nouveau prix de référence.
  if public.statut_de_facture(v_facture) = 'refusee' then
    raise exception 'Cette facture est rejetée' using errcode = 'P0001', detail = 'facture_rejetee';
  end if;
  select x.* into v_x from public.v_lignes_prix_reference x where x.facture_id = v_facture and x.ligne_id = p_ligne_id;
  if not found then
    raise exception 'Cette ligne n''est pas au-dessus du prix de référence' using errcode = 'P0001', detail = 'pas_de_depassement';
  end if;
  -- Le verrou de decider_hausse (deux décisions du même article passent l'une après l'autre), puis la ligne RELUE sous le verrou.
  perform pg_advisory_xact_lock(hashtextextended('hausse:' || public.espace_obligatoire() || ':' || v_x.article_fournisseur_id::text, 0));
  select x.* into v_x from public.v_lignes_prix_reference x where x.facture_id = v_facture and x.ligne_id = p_ligne_id;
  if not found then
    raise exception 'Cette ligne n''est pas au-dessus du prix de référence' using errcode = 'P0001', detail = 'pas_de_depassement';
  end if;
  if p_prix_vu is null or abs(round(v_x.prix_facture, 4) - round(p_prix_vu, 4)) > 0.0001 then
    raise exception 'Le prix a changé depuis l''affichage' using errcode = 'P0001', detail = 'prix_change';
  end if;
  select d.* into v_d from public.decisions_hausses d where d.id = v_x.decision_id and d.archive_le is null for update;
  if not found then
    raise exception 'Cette ligne n''est pas au-dessus du prix de référence' using errcode = 'P0001', detail = 'pas_de_depassement';
  end if;
  -- La date du nouveau prix : celle de la facture, jamais plus tôt que la date du prix de référence qu'il remplace (lue AVANT l'archivage).
  select greatest(v_x.date_facture, p.date_reference) into v_date from public.v_prix_reference p where p.decision_id = v_d.id;
  v_date := coalesce(v_date, v_x.date_facture);
  perform set_config('app.archivage_hausse', v_d.id::text, true);
  update public.decisions_hausses set archive_le = now() where id = v_d.id;
  perform set_config('app.archivage_hausse', '', true);
  perform public.journaliser_modification('decisions_hausses', v_d.id, 'archiver', p_qui, p_qui_id, to_jsonb(v_d),
    jsonb_build_object('raison', 'nouveau prix accepté depuis une facture'));
  perform set_config('app.hausse_par_fonction', 'oui', true);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, article_reference_id, coefficient_decision,
                                        decide_par, decide_par_id, remplace_id)
  values (v_d.article_fournisseur_id, 'acceptee', v_x.prix_facture, v_date, v_d.article_reference_id, v_d.coefficient_decision,
          btrim(p_qui), p_qui_id, v_d.id)
  returning id into v_id;
  perform set_config('app.hausse_par_fonction', '', true);
  perform public.journaliser_modification('decisions_hausses', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('article_fournisseur_id', v_d.article_fournisseur_id, 'decision', 'acceptee', 'prix_decision', v_x.prix_facture,
                       'date_prix_decision', v_date, 'date_facture', v_x.date_facture, 'facture_id', v_facture, 'ligne_id', p_ligne_id, 'prix_reference_avant', v_x.prix_reference,
                       'remplace_id', v_d.id));
  return v_id;
end $$;

-- ------------------------------------------------------------------ 3. Les droits (comme 051 et 052 ; 007 redonne tout à chaque rejeu)
revoke all on public.v_lignes_prix_reference from public, porte, robot_reflets, indicateurs;
grant select on public.v_lignes_prix_reference to porte, robot_reflets, indicateurs;
do $$
declare f text;
begin
  foreach f in array array['mettre_a_negocier_ligne(uuid, numeric, text, uuid)', 'contester_prix_ligne(uuid, numeric, text, uuid)', 'accepter_prix_ligne(uuid, numeric, text, uuid)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
