-- 162 : RETOUR ARRIÈRE (pas une migration ; joué par le test 162). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), avec l'accord du propriétaire. Rejouable. À jouer AVANT 161-revenir.sql, 137-revenir.sql ou 079-revenir.sql.
--   1. « message copié » et « Annuler » reprennent le texte de 079, mot pour mot (plus aucune copie écrite ni archivée) ;
--   2. les deux vues reprennent leurs colonnes de 137, mot pour mot (retirer des colonnes demande drop puis create, droits redits) ;
--   3. les deux fonctions de calcul sont retirées.
-- GARDÉ exprès : la table negociations_copies, ses lignes, son cadenas et son registre. Plus personne ne la lit ni ne l'écrit jusqu'au rejeu de 162.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

create or replace function public.noter_contacts_groupes(p_decision_ids uuid[], p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid; v_appel uuid := gen_random_uuid();
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Contact avec le fournisseur : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform set_config('app.appel_negociation', v_appel::text, true);
  for v_id in select distinct x from unnest(coalesce(p_decision_ids, '{}')) x where x is not null order by x loop
    perform public.noter_contact_decision(v_id, p_qui, p_qui_id);
  end loop;
  perform set_config('app.appel_negociation', '', true);
  if exists (select 1 from public.journal_negociation j where j.appel_id = v_appel) then
    return v_appel;
  end if;
  return null;
end $$;

create or replace function public.annuler_contacts_groupes(p_decision_ids uuid[], p_qui text, p_appel_id uuid default null, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid; v_d public.decisions_hausses%rowtype; v_c public.journal_negociation%rowtype; v_n int := 0;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Annuler un contact : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  for v_id in select distinct x from unnest(coalesce(p_decision_ids, '{}')) x where x is not null order by x loop
    perform pg_advisory_xact_lock(hashtextextended('resultat:' || public.espace_obligatoire() || ':' || v_id::text, 0));
    select d.* into v_d from public.decisions_hausses d where d.id = v_id for update;
    if not found then
      raise exception 'Décision introuvable' using errcode = 'P0001', detail = 'decision_introuvable';
    end if;
    if v_d.archive_le is not null then
      raise exception 'La décision sur cet article a changé entre-temps' using errcode = 'P0001', detail = 'decision_changee';
    end if;
    select j.* into v_c from public.journal_negociation j
     where j.decision_id = v_id and j.type = 'contact' and not exists (select 1 from public.journal_negociation a where a.annule_id = j.id)
     order by j.ecrit_le desc, j.id desc limit 1;
    if p_appel_id is not null and (not found or v_c.appel_id is distinct from p_appel_id) then
      continue;   -- M1 : son dernier contact n'est pas de cet appel : on n'y touche pas
    end if;
    v_n := v_n + 1;
    if not found or v_d.decision <> 'a_negocier' then
      raise exception 'Aucun contact à annuler' using errcode = 'P0001', detail = 'rien_a_annuler';
    end if;
    if lower(v_c.auteur) <> lower(btrim(p_qui))
       or (v_c.ecrit_le at time zone 'Europe/Paris')::date <> (now() at time zone 'Europe/Paris')::date
       or exists (select 1 from public.resultats_decisions r where r.decision_id = v_id and r.archive_le is null)
       or exists (select 1 from public.journal_negociation j where j.decision_id = v_id and j.type in ('suivi', 'resultat') and j.ecrit_le >= v_c.ecrit_le) then
      raise exception 'Ce contact ne peut plus être annulé' using errcode = 'P0001', detail = 'annulation_impossible';
    end if;
    perform set_config('app.journal_negociation_par_fonction', 'oui', true);
    insert into public.journal_negociation (decision_id, article_fournisseur_id, type, auteur, auteur_id, annule_id)
    values (v_d.id, v_d.article_fournisseur_id, 'contact_annule', btrim(p_qui), p_qui_id, v_c.id);
    perform set_config('app.journal_negociation_par_fonction', '', true);
    -- Plus aucun contact : la ligne redevient « À négocier ». Sinon (une relance annulée) : la date du premier contact reste.
    if v_d.contacte_le is not null and not exists (select 1 from public.journal_negociation j where j.decision_id = v_id and j.type = 'contact'
                                                     and not exists (select 1 from public.journal_negociation a where a.annule_id = j.id)) then
      perform set_config('app.annulation_contact_hausse', v_d.id::text, true);
      update public.decisions_hausses set contacte_le = null, contacte_par = null, contacte_par_id = null where id = v_d.id;
      perform set_config('app.annulation_contact_hausse', '', true);
      perform public.journaliser_modification('decisions_hausses', v_d.id, 'modification', p_qui, p_qui_id, to_jsonb(v_d),
        jsonb_build_object('raison', 'contact annulé'));
    end if;
  end loop;
  if v_n = 0 then
    raise exception 'Aucun contact à annuler' using errcode = 'P0001', detail = 'rien_a_annuler';
  end if;
end $$;

drop view if exists public.v_carnets_negociations;
drop view if exists public.v_carnets_hausses;
create or replace view public.v_carnets_hausses with (security_invoker = true) as
select c.id as carnet_id, c.article_fournisseur_id, a.fournisseur_id, a.designation, a.reference, c.sorte, c.date_depart, c.decision_id, c.date_arret,
       c.unite_normalisee, c.prix_reference, c.origine_reference, c.reference_ligne_id, c.reference_facture_id, c.reference_date, c.etat, c.total_euros, c.total_quantite, c.depense_ht,
       c.dernier_prix, c.date_dernier_achat, c.pourcentage, c.nb_achats, c.nb_hors_unite, c.refait_le
  from public.carnets_hausses c
  join public.articles_fournisseur a on a.id = c.article_fournisseur_id
 where c.archive_le is null;
comment on view public.v_carnets_hausses is 'Les carnets du coût des hausses en vigueur, un par article de fournisseur et par date de départ (ou par négociation), avec le fournisseur et le nom de l''article.';

create or replace view public.v_carnets_negociations with (security_invoker = true) as
select d.id as decision_id, d.article_fournisseur_id, a.fournisseur_id, c.id as carnet_id, coalesce(c.etat, 'sans_carnet') as etat,
       c.date_depart as date_reference, c.date_arret, c.unite_normalisee, c.prix_reference, c.origine_reference, c.reference_facture_id, c.reference_date,
       c.total_euros, c.total_quantite, c.depense_ht, c.dernier_prix, c.date_dernier_achat, c.pourcentage, c.nb_achats, c.nb_hors_unite, c.refait_le,
       n.facture_id, n.facture_reliee_par
  from public.decisions_hausses d
  join public.articles_fournisseur a on a.id = d.article_fournisseur_id
  left join public.carnets_hausses c on c.decision_id = d.id and c.sorte = 'negociation' and c.archive_le is null
  left join public.negociations_references n on n.decision_id = d.id and n.archive_le is null and c.id is not null
 where d.decision = 'a_negocier' and d.archive_le is null;
comment on view public.v_carnets_negociations is 'Une ligne par négociation en vigueur : les chiffres de son carnet (avoir demandé = total_euros). Sans carnet : etat = sans_carnet et le reste vide.';
revoke all on public.v_carnets_hausses, public.v_carnets_negociations from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_carnets_hausses, public.v_carnets_negociations to porte;
drop function if exists public.carnets_enjeu_an(numeric, numeric, numeric);
drop function if exists public.carnets_quantite_12_mois(jsonb, text);

do $$ begin
  if to_regclass('public.negociations_copies') is not null then
    revoke all on public.negociations_copies from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
  end if;
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
