-- 110 : « CE FOURNISSEUR VEND » compte tout de suite (spec 13 « article / pas article », PR 13a, décisions de Jérôme du 16/12/2026). Base seulement : aucun écran.
-- PLAN : PAS ENCORE INSTALLÉE. Jamais par le codeur. Installée dans TOUS les espaces (« tables partout »), avec le compte propriétaire, en une transaction
-- (psql -X -1 -v ON_ERROR_STOP=1, lock_timeout 5 s), sauvegarde avant, répétition à blanc, comptages avant / après.
-- AUCUNE DONNÉE EXISTANTE N'EST RÉÉCRITE : ni fournisseur, ni article, ni proposition, ni choix. L'affichage change par la vue (c'est voulu) : dès l'installation, les lignes des
-- fournisseurs déjà réglés « services » quittent la liste Articles et perdent l'étiquette « Article » (sauf celles qu'une personne a choisies et celles déjà rangées dans un article interne).
-- APRÈS UN REJEU DE 007 (droits des robots) OU DE 090 : REJOUER 110 (007 redonne des droits sur les vues ; 090 remet sa vue et sa fonction d'avant).
--
-- Ce que fait ce fichier :
--   1. modifier_fournisseur : refaite depuis la version de 062 (copie entière) avec le champ « vend » en plus : « materiaux », « services », « les_deux » ou null (retour à « inconnu ») ;
--      autre valeur ou autre type = champs_invalides. Le cadenas fournisseurs_vend_garde de 090 reste le garde-fou (une personne, par l'écran ou un assistant ; jamais n8n ni un robot).
--      Rien de changé = rien d'écrit ; journal : « vend » avant / après seulement s'il change.
--   2. v_articles_nature refaite (mêmes colonnes, même ordre, mêmes types, écrits à la main : 090 la rejoue par-dessus au 2e passage des migrations). La nature en vigueur, dans l'ordre :
--        (1) le choix d'une personne (nature_choisie) gagne toujours ; origine « personne » ;
--        (2) sinon une proposition VALABLE de la règle ou de l'IA (frais de port…) : elle passe AVANT le réglage du fournisseur (décision Q3) ; la proposition périmée
--            « fournisseur de services seulement » (écrite par l'ancien tri, règle (a) retirée du code) n'est PLUS une proposition valable ;
--        (3) sinon, fournisseur réglé « services » (« Autre chose » à l'écran) ET aucun rapprochement en cours (validé ou suggestion en attente) : « frais », origine « regle »,
--            raison « le fournisseur est réglé sur « Autre chose » ». Une ligne déjà rangée dans un article interne garde l'étiquette tant que le rapprochement n'est pas défait (Q4) ;
--        (4) sinon « article » (origine et raison nulles).
--      Le réglage « materiaux », « les_deux » et l'inconnu (null) font exactement la même chose en base : le tri ligne par ligne.
--   3. articles_a_suggerer refaite depuis la version de 090 (copie entière) : seul son filtre de nature change ; elle JOINT la vue (la règle n'est écrite qu'à un seul endroit).
--   4. v_fournisseurs_effet_vend (neuve) : par fournisseur, trois comptes d'ARTICLES DE FOURNISSEUR (les lignes de la liste Articles, pas les lignes de facture), lus par la
--      fiche pour la confirmation : articles_listes (nature « article », sans rapprochement, sans choix d'une personne : ce qui quitte la liste si l'on passe sur « Autre chose »),
--      articles_ranges (nature « article » avec un rapprochement en cours : ce qui reste), articles_retires_par_reglage (cas 3 : ce qui revient si l'on quitte « Autre chose »).
--      Une ligne par fournisseur, même à zéro. Tout se déduit de v_articles_nature : aucune seconde copie de la règle.
--   5. Le mode d'emploi : la ligne fournisseurs.vend écrite à la main (« Seule une personne change ce réglage. »).
-- Calcul « compliqué » au sens de Jérôme : ANNONCÉ et tranché (Q2 : effet immédiat). Aucune fonction « security definer ». Droits : porte seulement ; aucun robot n'a de droit neuf.
-- Rejouable. Retour arrière : scripts/110-revenir.sql (aucune ligne effacée). Prouvée par tests/110_vend_fournisseur.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.modifier_fournisseur(uuid, jsonb, text, uuid)') is null or to_regclass('public.v_articles_nature') is null
     or to_regprocedure('public.articles_a_suggerer(integer, uuid)') is null or to_regprocedure('public.remplir_mode_emploi()') is null
     or not exists (select 1 from pg_attribute where attrelid = 'public.fournisseurs'::regclass and attname = 'vend' and not attisdropped)
     or not exists (select 1 from pg_attribute where attrelid = 'public.fournisseurs'::regclass and attname = 'nom_court' and not attisdropped) then
    raise exception '110 demande les migrations 062 et 090';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. modifier_fournisseur : nom, e-mail, « essai » (écran seulement), « nom_court » et « vend »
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
  v_vend text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Fournisseur : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' then
    raise exception 'Fournisseur : un objet JSON est attendu' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  select k into v_inconnue from jsonb_object_keys(p_champs) k where k <> all (array['nom', 'email', 'essai', 'nom_court', 'vend']) order by k limit 1;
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
  v_vend := v_avant.vend;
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
  -- 110 : ce que vend le fournisseur. null = retour à « inconnu ». Le cadenas fournisseurs_vend_garde (090) refuse ensuite tout appelant qui n'est pas une personne.
  if p_champs ? 'vend' then
    if jsonb_typeof(p_champs -> 'vend') = 'null' then
      v_vend := null;
    elsif jsonb_typeof(p_champs -> 'vend') = 'string' and (p_champs ->> 'vend') = any (array['materiaux', 'services', 'les_deux']) then
      v_vend := p_champs ->> 'vend';
    else
      raise exception 'Fournisseur : ce que vend le fournisseur est « materiaux », « services » ou « les_deux »' using errcode = 'P0001', detail = 'champs_invalides';
    end if;
  end if;
  if p_champs ? 'essai' then v_essai := (p_champs ->> 'essai')::boolean; end if;
  if v_nom is not distinct from v_avant.nom and v_email is not distinct from v_avant.email and v_essai is not distinct from v_avant.essai
     and v_court is not distinct from v_avant.nom_court and v_vend is not distinct from v_avant.vend then
    return;   -- rien de changé : rien d'écrit
  end if;
  perform set_config('app.essai_par_fonction', 'oui', true);
  update public.fournisseurs set nom = v_nom, email = v_email, essai = v_essai, nom_court = v_court, vend = v_vend where id = p_id;
  perform set_config('app.essai_par_fonction', '', true);
  perform public.journaliser_modification('fournisseurs', p_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('nom', v_avant.nom, 'email', v_avant.email) || case when v_essai is distinct from v_avant.essai then jsonb_build_object('essai', v_avant.essai) else '{}'::jsonb end
      || case when v_court is distinct from v_avant.nom_court then jsonb_build_object('nom_court', v_avant.nom_court) else '{}'::jsonb end
      || case when v_vend is distinct from v_avant.vend then jsonb_build_object('vend', v_avant.vend) else '{}'::jsonb end,
    jsonb_build_object('nom', v_nom, 'email', v_email) || case when v_essai is distinct from v_avant.essai then jsonb_build_object('essai', v_essai) else '{}'::jsonb end
      || case when v_court is distinct from v_avant.nom_court then jsonb_build_object('nom_court', v_court) else '{}'::jsonb end
      || case when v_vend is distinct from v_avant.vend then jsonb_build_object('vend', v_vend) else '{}'::jsonb end);
end $$;

-- Droits : les mêmes que 021, 027 et 062 (create or replace les garde ; reposés ici pour que 110 se joue seule).
do $$ begin
  execute 'revoke all on function public.modifier_fournisseur(uuid, jsonb, text, uuid) from public, indicateurs';
  execute 'grant execute on function public.modifier_fournisseur(uuid, jsonb, text, uuid) to porte, robot_reflets';
end $$;

comment on column public.fournisseurs.vend is 'Ce que vend ce fournisseur : materiaux, services ou les_deux ; nul = inconnu. Écrit par une personne (fiche du fournisseur, modifier_fournisseur, 110). « services » : ses articles ne sont pas des articles, sauf choix d''une personne, proposition valable ou rapprochement en cours (v_articles_nature).';

-- ------------------------------------------------------------------ 2. La nature en vigueur : la règle, écrite à UN seul endroit
-- Types écrits à la main (::text) : 090 rejoue sa propre vue par-dessus au 2e passage, « create or replace view » exige les mêmes noms, ordre et types.
-- La raison « fournisseur de services seulement » (origine « regle ») est la proposition périmée de l'ancien tri : même chaîne que RAISON_VEND_PERIMEE
-- (functions/src/base/articles-nature.js, test « C3 » de tests/articles-nature.test.js).
create or replace view public.v_articles_nature with (security_invoker = true) as
select a.id as article_fournisseur_id,
       (case when c.par_personne then a.nature_choisie
             when c.proposition_valable then a.nature_proposee
             when c.par_reglage then 'frais'
             else 'article' end)::text as nature,
       (case when c.par_personne then 'personne'
             when c.proposition_valable then a.nature_origine
             when c.par_reglage then 'regle'
             else null end)::text as origine,
       (case when c.par_personne then a.nature_raison
             when c.proposition_valable then a.nature_raison
             when c.par_reglage then 'le fournisseur est réglé sur « Autre chose »'
             else null end)::text as raison,
       (a.nature_choisie is not null) as choisie_par_une_personne
  from public.articles_fournisseur a
  left join public.fournisseurs f on f.id = a.fournisseur_id
  cross join lateral (
    select a.nature_choisie is not null as par_personne,
           (a.nature_proposee is not null and (a.nature_origine = 'regle' and a.nature_raison = 'fournisseur de services seulement') is not true) as proposition_valable,
           (f.vend = 'services' and not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = a.id)) is true as par_reglage
  ) c;

-- ------------------------------------------------------------------ 3. articles_a_suggerer : copie entière de 090, seul le filtre de nature change (jointure de la vue)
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
    join public.v_articles_nature n on n.article_fournisseur_id = a.id
    left join public.v_td_articles_poids w on w.article_fournisseur_id = a.id
    left join dernier_prix dp on dp.aid = a.id
    left join regarde rg on rg.aid = a.id
   where not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = a.id)
     and n.nature = 'article'
     and a.id not in (select aid from pris)
   order by rg.le nulls first, coalesce(w.achete_ht_12_mois, 0) desc, coalesce(w.nb_factures_12_mois, 0) desc, a.id
   limit least(greatest(coalesce(p_limite, 5000), 1), 5000)
$$;

-- ------------------------------------------------------------------ 4. Ce que changerait un passage du réglage (lu par la fiche, pour la confirmation)
create or replace view public.v_fournisseurs_effet_vend with (security_invoker = true) as
select f.id as fournisseur_id,
       (count(a.id) filter (where n.nature = 'article' and not n.choisie_par_une_personne and r.aid is null))::integer as articles_listes,
       (count(a.id) filter (where n.nature = 'article' and r.aid is not null))::integer as articles_ranges,
       (count(a.id) filter (where n.origine = 'regle' and n.raison = 'le fournisseur est réglé sur « Autre chose »'))::integer as articles_retires_par_reglage
  from public.fournisseurs f
  left join public.articles_fournisseur a on a.fournisseur_id = f.id
  left join public.v_articles_nature n on n.article_fournisseur_id = a.id
  left join (select distinct r0.article_fournisseur_id as aid from public.rapprochements_articles r0) r on r.aid = a.id
 group by f.id;

-- ------------------------------------------------------------------ 5. Les droits (modèle 090 : porte seulement ; aucun robot)
revoke all on public.v_articles_nature, public.v_fournisseurs_effet_vend from public, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_articles_nature, public.v_fournisseurs_effet_vend to porte;
revoke all on function public.articles_a_suggerer(integer, uuid) from public, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.articles_a_suggerer(integer, uuid) to porte;

-- ------------------------------------------------------------------ 6. Le mode d'emploi (écrit à la main : une personne seulement, par le cadenas de 090)
select public.structure_debut();
select public.remplir_mode_emploi();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
values ('fournisseurs', 'vend', 'saisi', 'oui', 'Seule une personne change ce réglage.', true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
  ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
