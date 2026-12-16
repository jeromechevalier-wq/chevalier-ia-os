-- 110 : RETOUR ARRIÈRE (pas une migration ; joué par le test 110). Compte propriétaire des fonctions et des vues, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE.
--   1. retire la vue v_fournisseurs_effet_vend (la fiche se replie seule : « nombre non disponible ») ;
--   2. remet v_articles_nature et articles_a_suggerer À L'IDENTIQUE du texte de 090 (mot pour mot) : la nature redevient coalesce(choix, proposition, « article ») ;
--   3. remet modifier_fournisseur À L'IDENTIQUE du texte de 062 (mot pour mot) : « vend » redevient un champ_non_modifiable.
-- ATTENTION : ce script ne remet PAS la règle (a) du tri dans le code (functions/src/base/articles-nature.js, retirée par la même PR) : pour la retrouver, annuler aussi la PR.
-- Après ce retour arrière (sans annuler la PR), un fournisseur réglé « services » n'a donc PLUS AUCUN EFFET : ni la vue ni le tri ne le regardent.
-- GARDÉ exprès : la colonne fournisseurs.vend et ses valeurs, le cadenas de 090, la ligne du mode d'emploi (sa phrase reste vraie), le commentaire de la colonne.
-- Pour tout remettre : migrations/110_vend_fournisseur.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

drop view if exists public.v_fournisseurs_effet_vend;

create or replace view public.v_articles_nature with (security_invoker = true) as
select a.id as article_fournisseur_id,
       coalesce(a.nature_choisie, a.nature_proposee, 'article') as nature,
       case when a.nature_choisie is not null then 'personne' else a.nature_origine end as origine,
       a.nature_raison as raison,
       (a.nature_choisie is not null) as choisie_par_une_personne
  from public.articles_fournisseur a;

create or replace function public.articles_a_suggerer(p_limite integer default 5000, p_passe uuid default null)
returns table(article_fournisseur_id uuid, fournisseur text, fournisseur_court text, reference text, designation text, nom_court text, unite text, unite_normalisee text,
              prix_unitaire_ht numeric, nb_lignes integer, depense_ht numeric, regarde_le timestamptz)
language sql stable
set search_path = public, pg_temp as $$
  with dernier_prix as (
    select distinct on (l.article_fournisseur_id) l.article_fournisseur_id as aid, l.prix_net
      from public.v_td_prix_lignes l
     where l.article_fournisseur_id is not null
     order by l.article_fournisseur_id, l.date_prix desc, l.ligne_id
  ), regarde as (
    select la.article_fournisseur_id as aid, max(l.reserve_le) as le
      from public.suggestions_ia_lots_articles la join public.suggestions_ia_lots l on l.id = la.lot_id and l.espace_id = la.espace_id
     where l.etat = 'fait' group by la.article_fournisseur_id
  ), pris as (
    select la.article_fournisseur_id as aid
      from public.suggestions_ia_lots_articles la join public.suggestions_ia_lots l on l.id = la.lot_id and l.espace_id = la.espace_id
     where p_passe is not null and la.passe_id = p_passe and l.etat in ('reserve', 'fait', 'abandonne')
    union
    select la.article_fournisseur_id
      from public.suggestions_ia_lots_articles la join public.suggestions_ia_lots l on l.id = la.lot_id and l.espace_id = la.espace_id
     where p_passe is not null and la.passe_id = p_passe and l.etat = 'a_refaire'
     group by la.article_fournisseur_id having count(*) >= 2
  )
  select a.id, f.nom::text, f.nom_court::text, a.reference::text, a.designation::text, a.nom_court::text, a.unite::text, a.unite_normalisee::text,
         dp.prix_net::numeric, coalesce(w.nb_factures_12_mois, 0)::integer, coalesce(w.achete_ht_12_mois, 0)::numeric, rg.le
    from public.articles_fournisseur a
    join public.fournisseurs f on f.id = a.fournisseur_id
    left join public.v_td_articles_poids w on w.article_fournisseur_id = a.id
    left join dernier_prix dp on dp.aid = a.id
    left join regarde rg on rg.aid = a.id
   where not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = a.id)
     and coalesce(a.nature_choisie, a.nature_proposee, 'article') = 'article'
     and a.id not in (select aid from pris)
   order by rg.le nulls first, coalesce(w.achete_ht_12_mois, 0) desc, coalesce(w.nb_factures_12_mois, 0) desc, a.id
   limit least(greatest(coalesce(p_limite, 5000), 1), 5000)
$$;

revoke all on public.v_articles_nature from public, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_articles_nature to porte;
revoke all on function public.articles_a_suggerer(integer, uuid) from public, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.articles_a_suggerer(integer, uuid) to porte;

create or replace function public.modifier_fournisseur(p_id uuid, p_champs jsonb, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare
  v_avant public.fournisseurs%rowtype;
  v_inconnue text;
  v_nom text;
  v_email text;
  v_essai boolean;
  v_court text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Fournisseur : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' then
    raise exception 'Fournisseur : un objet JSON est attendu' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  select k into v_inconnue from jsonb_object_keys(p_champs) k where k <> all (array['nom', 'email', 'essai', 'nom_court']) order by k limit 1;
  if v_inconnue is not null then
    raise exception 'Fournisseur : ce champ ne se modifie pas ici (%)', v_inconnue using errcode = 'P0001', detail = 'champ_non_modifiable';
  end if;
  if p_champs ? 'essai' then
    if jsonb_typeof(p_champs -> 'essai') <> 'boolean' then
      raise exception 'Fournisseur : « essai » est vrai ou faux' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    if coalesce(current_setting('app.par_ou', true), '') <> 'ecran' then
      raise exception 'Fournisseur : seul l''écran marque un fournisseur d''essai' using errcode = 'P0001', detail = 'essai_reserve';
    end if;
  end if;
  select * into v_avant from public.fournisseurs f where f.id = p_id for update;
  if not found then
    raise exception 'Fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable';
  end if;
  v_nom := v_avant.nom;
  v_email := v_avant.email;
  v_essai := v_avant.essai;
  v_court := v_avant.nom_court;
  if p_champs ? 'nom' then
    if jsonb_typeof(p_champs -> 'nom') not in ('string', 'null') then
      raise exception 'Fournisseur : le nom doit être un texte' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    v_nom := btrim(regexp_replace(coalesce(p_champs ->> 'nom', ''), '\s+', ' ', 'g'));
    if char_length(v_nom) = 0 then
      raise exception 'Fournisseur : le nom est obligatoire' using errcode = 'P0001', detail = 'nom_obligatoire';
    end if;
    if char_length(v_nom) > 200 then
      raise exception 'Fournisseur : le nom est trop long (200 caractères au plus)' using errcode = 'P0001', detail = 'nom_trop_long';
    end if;
  end if;
  if p_champs ? 'email' then
    if jsonb_typeof(p_champs -> 'email') not in ('string', 'null') then
      raise exception 'Fournisseur : l''e-mail doit être un texte' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    v_email := nullif(btrim(coalesce(p_champs ->> 'email', '')), '');
    if v_email is not null and (char_length(v_email) > 254 or not public.est_email(v_email)) then
      raise exception 'Fournisseur : cette adresse e-mail n''est pas valide' using errcode = 'P0001', detail = 'email_invalide';
    end if;
  end if;
  if p_champs ? 'nom_court' then
    if jsonb_typeof(p_champs -> 'nom_court') not in ('string', 'null') then
      raise exception 'Fournisseur : le nom court doit être un texte' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
    v_court := nullif(btrim(regexp_replace(replace(coalesce(p_champs ->> 'nom_court', ''), chr(160), ' '), '\s+', ' ', 'g')), '');
    if char_length(v_court) > 14 then
      raise exception 'Fournisseur : le nom court est trop long (14 caractères au plus)' using errcode = 'P0001', detail = 'nom_court_trop_long';
    end if;
  end if;
  if p_champs ? 'essai' then v_essai := (p_champs ->> 'essai')::boolean; end if;
  if v_nom is not distinct from v_avant.nom and v_email is not distinct from v_avant.email and v_essai is not distinct from v_avant.essai
     and v_court is not distinct from v_avant.nom_court then
    return;   -- rien de changé : rien d'écrit
  end if;
  perform set_config('app.essai_par_fonction', 'oui', true);
  update public.fournisseurs set nom = v_nom, email = v_email, essai = v_essai, nom_court = v_court where id = p_id;
  perform set_config('app.essai_par_fonction', '', true);
  perform public.journaliser_modification('fournisseurs', p_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('nom', v_avant.nom, 'email', v_avant.email) || case when v_essai is distinct from v_avant.essai then jsonb_build_object('essai', v_avant.essai) else '{}'::jsonb end
      || case when v_court is distinct from v_avant.nom_court then jsonb_build_object('nom_court', v_avant.nom_court) else '{}'::jsonb end,
    jsonb_build_object('nom', v_nom, 'email', v_email) || case when v_essai is distinct from v_avant.essai then jsonb_build_object('essai', v_essai) else '{}'::jsonb end
      || case when v_court is distinct from v_avant.nom_court then jsonb_build_object('nom_court', v_court) else '{}'::jsonb end);
end $$;

do $$ begin
  execute 'revoke all on function public.modifier_fournisseur(uuid, jsonb, text, uuid) from public, indicateurs';
  execute 'grant execute on function public.modifier_fournisseur(uuid, jsonb, text, uuid) to porte, robot_reflets';
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
