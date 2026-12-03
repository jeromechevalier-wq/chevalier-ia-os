-- 052 : RETOUR ARRIÈRE. Remet À L'IDENTIQUE ce que 052 a refait : les trois vues v_prix_reference, v_lignes_prix_reference et v_negociations (texte de 051), les fonctions
-- decider_hausse et decisions_hausses_garde (texte de 043) et noter_resultat_decision (signature et texte de 048, avec ses droits). Retire ce que 052 a ajouté pour lire et
-- écrire « À négocier » : les deux vues (v_discussions, v_discussions_resultats) et les trois fonctions (mettre_a_negocier_ligne, noter_contact_decision, porteur_reference) ;
-- retire à la porte le droit de modifier contacte_le, contacte_par et contacte_par_id.
-- Ce n'est PAS une migration (le test 53 le joue sur une base jetable ; les tests 45 à 50, 52 le jouent au début pour repartir de la base de 051).
--
-- GARDÉ exprès : les colonnes nouvelles (reference_gardee_decision_id, facture_origine_id, ligne_origine_id, prix_facture_origine, quantite_origine, ecart_demande,
-- contacte_le, contacte_par, contacte_par_id, somme_remboursee), leurs contraintes, leur mode d'emploi, et TOUTES les lignes (rien n'est écrit ni effacé). Les lignes
-- « à négocier » déjà posées restent des décisions comme les autres ; leur prix gardé n'est plus lu (le prix de référence redevient celui de 051).
-- Après ce retour : la date de fin et la règle de date de 051 jouent de nouveau, un refus « pas une baisse » revient, une facture refusée ne sonne plus. L'écran et
-- l'assistant se replient seuls (vues absentes : cas vide, sans erreur).
--
-- ORDRE complet des retours arrière : 053-revenir (ce fichier refuse tant que 053 est installée), CE fichier, puis 051-revenir (qui refuse tant que 052 est installée), 049-revenir, 048-revenir, 047-revenir, 046-revenir,
-- 044-revenir, 043-revenir.
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/052-revenir.sql
--   commit;
-- Rejouable : sans 052, il remet les trois vues et les trois fonctions à l'identique (sans effet) et ne retire rien. Après un retour arrière, la prochaine installation se
-- refait par migrations/052_a_negocier.sql.

-- Le refus arrête ce fichier (« \quit » : seul ce fichier s'arrête), même si l'appelant a mis ON_ERROR_STOP à 0.
-- 053 (03/12/2026) : refus tant que 053 est installée (053-revenir d'abord) : 053 a refait la garde de decisions_hausses (texte de 052 + la note de suivi) et sa fonction et sa vue lisent les colonnes de 052.
select (to_regprocedure('public.noter_suivi_decision(uuid, text, text, uuid)') is not null) as revenir_052_bloque_053 \gset
\if :revenir_052_bloque_053
do $$ begin raise exception '052-revenir : la migration 053 est installée : joue d''abord scripts/053-revenir.sql (rien n''a été fait).'; end $$;
\quit
\endif

do $$ begin
  -- Les trois vues : le texte de 051 (seulement si 051 est installée).
  if to_regclass('public.v_prix_reference') is not null and to_regclass('public.v_negociations') is not null then
    execute $v$
create or replace view public.v_prix_reference with (security_invoker = true) as
select d.article_fournisseur_id, d.id as decision_id, r.id as resultat_id,
       case when d.decision = 'acceptee' then 'accepte' else 'negocie' end as genre,
       case when d.decision = 'acceptee' then d.prix_decision else r.prix_obtenu end as prix_reference,
       case when d.decision = 'acceptee' then (d.decide_le at time zone 'Europe/Paris')::date else (r.saisi_le at time zone 'Europe/Paris')::date end as fixe_le,
       case when d.decision = 'acceptee' then d.decide_par else r.saisi_par end as fixe_par,
       r.date_fin, d.article_reference_id, d.coefficient_decision,
       case when d.decision = 'acceptee' then d.date_vue else (r.saisi_le at time zone 'Europe/Paris')::date end as date_reference
  from public.decisions_hausses d
  left join public.resultats_decisions r on r.decision_id = d.id and r.archive_le is null and r.resultat = 'obtenu' and d.decision = 'a_negocier'
 where d.archive_le is null
   and (d.decision = 'acceptee' or r.id is not null)
$v$;
    execute $v$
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
                          and ((public.normaliser_reference(l.reference_fournisseur) is not null
                                and a.reference_normalisee = public.normaliser_reference(l.reference_fournisseur))
                               or (public.normaliser_reference(l.reference_fournisseur) is null and a.reference_normalisee is null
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
   where (x.date_facture > p.date_reference
          or (p.genre = 'accepte' and x.statut_facture = 'a_valider')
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
 where round(c.prix_facture, 2) > round(c.prix_reference, 2)
$v$;
    execute $v$
create or replace view public.v_negociations with (security_invoker = true) as
with jour as (
  select (now() at time zone 'Europe/Paris')::date as j
), d as materialized (
  select d.id as decision_id, d.article_fournisseur_id, d.prix_decision, d.date_vue, d.article_reference_id, d.coefficient_decision, d.decide_par, d.decide_le,
         d.archive_le as decision_archivee_le
    from public.decisions_hausses d
   where d.decision = 'a_negocier'
), r as materialized (
  select r.id, r.decision_id, r.resultat, r.prix_obtenu, r.date_fin, r.note, r.prix_avant, r.date_avant, r.prix_moyen_avant, r.mois_couverts_avant,
         r.saisi_par, r.saisi_le
    from public.resultats_decisions r
   where r.archive_le is null
), cartes as materialized (
  select c.article_fournisseur_id, c.quantite_periode, c.montant_periode, c.surcout_an from public.v_hausses_cartes c
), calcul as materialized (
  select s.article_fournisseur_id, s.mois_couverts, s.surcout_an_moyen, s.ecart_unitaire_moyen from public.v_hausses_calcul_surcout s
), mois as (
  -- Les mois couverts de l'espace : UN nombre (le même sur toutes les lignes de 047) ; vide si aucun article n'a de surcoût.
  select max(k.mois_couverts) as mois_couverts from calcul k
), lignes as (
  select d.*, r.id as resultat_id, r.resultat, r.prix_obtenu, r.date_fin, r.note, r.saisi_par, r.saisi_le,
         af.fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur, af.designation, af.reference as reference_fournisseur,
         case when d.article_reference_id is not null and d.coefficient_decision is not null then coalesce(nullif(btrim(ar.unite_reference), ''), af.unite)
              else af.unite end as unite_prix,
         case when r.resultat = 'refuse' then 'refusee'
              when r.resultat = 'obtenu' and d.decision_archivee_le is null then 'negociee'
              when r.resultat = 'obtenu' then 'terminee'
              when d.decision_archivee_le is not null then 'terminee'
              else 'a_negocier' end as etat,
         (r.id is null and d.decision_archivee_le is not null) as terminee_sans_resultat,
         jr.j,
         coalesce(r.prix_avant, d.prix_decision) as prix_avant,
         coalesce(r.date_avant, d.date_vue) as date_avant,
         case when r.id is not null then r.prix_moyen_avant else nullif(round(c.montant_periode / nullif(c.quantite_periode, 0), 4), 0) end as prix_moyen_avant,
         case when r.id is not null then r.mois_couverts_avant else m.mois_couverts end as mois_couverts_avant,
         c.quantite_periode, m.mois_couverts, c.surcout_an as surcout_cartes,
         case when k.ecart_unitaire_moyen is not null then k.surcout_an_moyen end as surcout_moyen_calcul
    from d
    cross join jour jr
    cross join mois m
    left join r on r.decision_id = d.decision_id
    join public.articles_fournisseur af on af.id = d.article_fournisseur_id
    left join public.fournisseurs fo on fo.id = af.fournisseur_id
    left join public.articles_reference ar on ar.id = d.article_reference_id
    left join cartes c on c.article_fournisseur_id = d.article_fournisseur_id
    left join calcul k on k.article_fournisseur_id = d.article_fournisseur_id
), chiffres as (
  select l.*,
         case when l.etat = 'terminee' then (l.decision_archivee_le at time zone 'Europe/Paris')::date end as fin_le,
         coalesce((l.saisi_le at time zone 'Europe/Paris')::date, (l.decide_le at time zone 'Europe/Paris')::date) as depuis,
         round(nullif(l.quantite_periode, 0) * 12 / l.mois_couverts, 3) as quantite_an,
         -- Une « refusée » dont la décision a été remplacée (archivée) ne garde plus de surcoût : la hausse n'est plus celle qu'on a refusée (décision prise seul).
         case when l.etat = 'a_negocier' or (l.etat = 'refusee' and l.decision_archivee_le is null) then l.surcout_cartes end as surcout_an,
         case when l.etat = 'a_negocier' or (l.etat = 'refusee' and l.decision_archivee_le is null) then l.surcout_moyen_calcul end as surcout_an_moyen,
         case when l.etat = 'negociee' then
           round((round(l.prix_avant, 4) - round(l.prix_obtenu, 4)) * nullif(l.quantite_periode, 0) * 12 / round(l.mois_couverts, 2), 2) end as economies_an,
         case when l.etat = 'negociee' then
           case when l.prix_moyen_avant is not null then
             round(greatest(round(l.prix_moyen_avant, 4) - round(l.prix_obtenu, 4), 0) * nullif(l.quantite_periode, 0) * 12 / round(l.mois_couverts, 2), 2) end end as economies_an_moyen
    from lignes l
)
select x.decision_id, x.article_fournisseur_id, x.fournisseur_id, x.fournisseur, x.designation, x.reference_fournisseur, x.unite_prix,
       x.decide_par, x.decide_le, x.decision_archivee_le, x.resultat_id, x.resultat, x.prix_obtenu, x.date_fin, x.note, x.saisi_par, x.saisi_le,
       x.etat, x.terminee_sans_resultat, x.fin_le, x.depuis, (x.j - x.depuis)::integer as jours_depuis,
       (x.etat = 'a_negocier' and x.j - x.depuis > 14) as en_retard,
       x.prix_avant, x.date_avant, x.prix_moyen_avant, x.mois_couverts_avant,
       x.quantite_periode, x.mois_couverts, x.quantite_an,
       x.surcout_an, x.surcout_an_moyen, x.economies_an, x.economies_an_moyen,
       case when x.etat = 'negociee' then x.economies_an when x.etat in ('a_negocier', 'refusee') then x.surcout_an end as en_jeu_an,
       case when x.etat = 'negociee' then x.economies_an_moyen when x.etat in ('a_negocier', 'refusee') then x.surcout_an_moyen end as en_jeu_an_moyen,
       case when x.etat = 'negociee' then 'economies' when x.etat in ('a_negocier', 'refusee') then 'surcout' end as genre_en_jeu,
       x.article_reference_id as reference_decision_id
  from chiffres x
$v$;
  end if;
end $$;

do $do$ begin
  -- La garde et decider_hausse : le texte de 043 (seulement si 043 est installée).
  if to_regclass('public.decisions_hausses') is not null then
    execute $v$
create or replace function public.decisions_hausses_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_geres text[] := array['archive_le', 'archive_par', 'modifie_le', 'modifie_par', 'par_ou'];
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('app.hausse_par_fonction', true), '') <> 'oui' then
      raise exception 'Une décision sur une hausse se prend seulement avec les boutons de la carte (Prix et hausses)'
        using errcode = 'P0001', detail = 'decision_par_bouton';
    end if;
    new.decide_le := now();
    return new;
  end if;
  if old.archive_le is null and new.archive_le is not null
     and coalesce(current_setting('app.archivage_hausse', true), '') = old.id::text
     and (to_jsonb(new) - v_geres) = (to_jsonb(old) - v_geres) then
    return new;
  end if;
  raise exception 'Une décision sur une hausse ne se modifie pas : on en prend une nouvelle avec les boutons de la carte'
    using errcode = 'P0001', detail = 'decision_figee';
end $$;
$v$;
    execute $v$
create or replace function public.decider_hausse(p_article_fournisseur_id uuid, p_decision text, p_date_prix_vu date, p_prix_vu numeric,
                                                 p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_e record; v_d public.decisions_hausses%rowtype; v_trouve boolean; v_id uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Décision sur une hausse : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_decision is null or not (p_decision = any (public.liste_decisions_hausse())) then
    raise exception 'Décision inconnue (Acceptée, À négocier ou Changer de fournisseur)' using errcode = 'P0001', detail = 'decision_inconnue';
  end if;
  -- Deux décisions du même article passent l'une après l'autre.
  perform pg_advisory_xact_lock(hashtextextended('hausse:' || public.espace_obligatoire() || ':' || p_article_fournisseur_id::text, 0));
  perform 1 from public.articles_fournisseur a where a.id = p_article_fournisseur_id;
  if not found then
    raise exception 'Article introuvable' using errcode = 'P0001', detail = 'article_introuvable';
  end if;
  select e.* into v_e from public.v_hausses_etat e where e.article_fournisseur_id = p_article_fournisseur_id;
  if not found or not v_e.en_hausse then
    raise exception 'Ce prix n''est plus en hausse sur 12 mois' using errcode = 'P0001', detail = 'pas_en_hausse';
  end if;
  if p_date_prix_vu is distinct from v_e.date_dernier or p_prix_vu is null
     or abs(round(v_e.prix_dernier, 4) - round(p_prix_vu, 4)) > 0.0001 then
    raise exception 'Le prix a changé depuis l''affichage' using errcode = 'P0001', detail = 'prix_change';
  end if;
  select d.* into v_d from public.decisions_hausses d
   where d.article_fournisseur_id = p_article_fournisseur_id and d.archive_le is null
   for update;
  v_trouve := found;
  if v_trouve and v_d.decision = p_decision and not v_e.a_traiter then
    return v_d.id;   -- double clic : rien d'écrit
  end if;
  if v_trouve then
    perform set_config('app.archivage_hausse', v_d.id::text, true);
    update public.decisions_hausses set archive_le = now() where id = v_d.id;
    perform set_config('app.archivage_hausse', '', true);
    perform public.journaliser_modification('decisions_hausses', v_d.id, 'archiver', p_qui, p_qui_id, to_jsonb(v_d),
      jsonb_build_object('raison', 'nouvelle décision'));
  end if;
  perform set_config('app.hausse_par_fonction', 'oui', true);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, article_reference_id, coefficient_decision,
                                        decide_par, decide_par_id, remplace_id)
  values (p_article_fournisseur_id, p_decision, v_e.prix_dernier, v_e.date_dernier, v_e.article_reference_id, v_e.coefficient,
          btrim(p_qui), p_qui_id, case when v_trouve then v_d.id end)
  returning id into v_id;
  perform set_config('app.hausse_par_fonction', '', true);
  perform public.journaliser_modification('decisions_hausses', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('article_fournisseur_id', p_article_fournisseur_id, 'decision', p_decision, 'prix_decision', v_e.prix_dernier,
                       'date_prix_decision', v_e.date_dernier, 'variation_pct', v_e.variation_pct, 'remplace_id', case when v_trouve then v_d.id end));
  return v_id;
end $$;
$v$;
  end if;
  -- noter_resultat_decision : la signature et le texte de 048 (seulement si 048 est installée), avec ses droits.
  if to_regclass('public.resultats_decisions') is not null then
    drop function if exists public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid, numeric);
    execute $v$
create or replace function public.noter_resultat_decision(p_decision_id uuid, p_resultat text, p_prix_obtenu numeric, p_date_fin date, p_note text,
                                                          p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_d public.decisions_hausses%rowtype; v_r public.resultats_decisions%rowtype; v_trouve boolean; v_id uuid; v_note text;
  v_jour date := (now() at time zone 'Europe/Paris')::date; v_prix_moyen numeric; v_mois numeric;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Résultat d''une négociation : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_resultat is null or not (p_resultat = any (public.liste_resultats_decision())) then
    raise exception 'Résultat inconnu (J''ai obtenu un prix, ou Refusé)' using errcode = 'P0001', detail = 'resultat_inconnu';
  end if;
  -- Deux résultats de la même décision passent l'un après l'autre.
  perform pg_advisory_xact_lock(hashtextextended('resultat:' || public.espace_obligatoire() || ':' || coalesce(p_decision_id::text, ''), 0));
  -- « for key share » : pendant qu'on note, la décision ne peut pas être supprimée ni sa clé changée (son archivage, lui, passe : il est vu juste après).
  select d.* into v_d from public.decisions_hausses d where d.id = p_decision_id for key share;
  if not found then
    raise exception 'Décision introuvable' using errcode = 'P0001', detail = 'decision_introuvable';
  end if;
  if v_d.archive_le is not null then
    raise exception 'La décision sur cet article a changé entre-temps' using errcode = 'P0001', detail = 'decision_changee';
  end if;
  if v_d.decision <> 'a_negocier' then
    raise exception 'Cet article n''est pas « À négocier »' using errcode = 'P0001', detail = 'pas_a_negocier';
  end if;
  if p_resultat = 'obtenu' then
    if p_prix_obtenu is null or p_prix_obtenu <= 0 then
      raise exception 'Le prix obtenu est obligatoire' using errcode = 'P0001', detail = 'prix_manquant';
    end if;
    if round(p_prix_obtenu, 4) >= round(v_d.prix_decision, 4) then
      raise exception 'Ce n''est pas une baisse : choisis Refusé' using errcode = 'P0001', detail = 'prix_pas_plus_bas';
    end if;
    if p_date_fin is not null and p_date_fin < v_jour then
      raise exception 'La date de fin est déjà passée' using errcode = 'P0001', detail = 'date_fin_passee';
    end if;
  elsif p_prix_obtenu is not null or p_date_fin is not null then
    raise exception 'Refusé : ni prix obtenu ni date de fin' using errcode = 'P0001', detail = 'prix_inutile';
  end if;
  v_note := case when char_length(btrim(coalesce(p_note, ''))) = 0 then null else p_note end;
  select r.* into v_r from public.resultats_decisions r where r.decision_id = p_decision_id and r.archive_le is null for update;
  v_trouve := found;
  if v_trouve and v_r.resultat = p_resultat and round(v_r.prix_obtenu, 4) is not distinct from round(p_prix_obtenu, 4)
     and v_r.date_fin is not distinct from p_date_fin and v_r.note is not distinct from v_note then
    return v_r.id;   -- double clic : rien d'écrit
  end if;
  -- Le prix moyen et les mois couverts du jour (copiés, jamais recalculés ensuite).
  select round(c.montant_periode / nullif(c.quantite_periode, 0), 4) into v_prix_moyen
    from public.v_hausses_cartes c where c.article_fournisseur_id = v_d.article_fournisseur_id;
  select max(s.mois_couverts) into v_mois from public.v_hausses_calcul_surcout s;
  if v_trouve then
    perform set_config('app.archivage_resultat', v_r.id::text, true);
    update public.resultats_decisions set archive_le = now() where id = v_r.id;
    perform set_config('app.archivage_resultat', '', true);
    perform public.journaliser_modification('resultats_decisions', v_r.id, 'archiver', p_qui, p_qui_id,
      (to_jsonb(v_r) - 'note') || jsonb_build_object('note_longueur', char_length(coalesce(v_r.note, ''))),
      jsonb_build_object('raison', 'nouveau résultat'));
  end if;
  perform set_config('app.resultat_par_fonction', 'oui', true);
  insert into public.resultats_decisions (decision_id, resultat, prix_obtenu, date_fin, note, prix_avant, date_avant, prix_moyen_avant, mois_couverts_avant,
                                          saisi_par, saisi_par_id, remplace_id)
  values (p_decision_id, p_resultat, p_prix_obtenu, p_date_fin, v_note, v_d.prix_decision, v_d.date_vue, nullif(v_prix_moyen, 0), v_mois,
          btrim(p_qui), p_qui_id, case when v_trouve then v_r.id end)
  returning id into v_id;
  perform set_config('app.resultat_par_fonction', '', true);
  perform public.journaliser_modification('resultats_decisions', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('decision_id', p_decision_id, 'resultat', p_resultat, 'prix_obtenu', p_prix_obtenu, 'date_fin', p_date_fin,
                       'prix_avant', v_d.prix_decision, 'prix_moyen_avant', nullif(v_prix_moyen, 0), 'note_longueur', char_length(coalesce(v_note, '')),
                       'remplace_id', case when v_trouve then v_r.id end));
  return v_id;
end $$;
$v$;
    revoke all on function public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid) from public, indicateurs, robot_reflets;
    grant execute on function public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid) to porte;
  end if;
end $do$;

drop view if exists public.v_discussions_resultats;
drop view if exists public.v_discussions;
drop function if exists public.mettre_a_negocier_ligne(uuid, numeric, text, uuid);
drop function if exists public.noter_contact_decision(uuid, text, uuid);
drop function if exists public.porteur_reference(uuid);
do $$ begin
  if to_regclass('public.decisions_hausses') is not null
     and exists (select 1 from pg_attribute a where a.attrelid = 'public.decisions_hausses'::regclass and a.attname = 'contacte_le' and not a.attisdropped) then
    revoke update (contacte_le, contacte_par, contacte_par_id) on public.decisions_hausses from porte;
  end if;
end $$;
