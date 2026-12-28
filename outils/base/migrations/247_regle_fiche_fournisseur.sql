-- 247 : RÈGLE DE FICHE PAR FOURNISSEUR (28/12/2026). « Chez ce fournisseur, un libellé qui contient X, sauf Y, dans ces unités → telle fiche ». PLAN : PAS ENCORE INSTALLÉE.
-- Installation SEULE, par son fichier, APRÈS 244 : sauvegarde avant, répétition à blanc, une transaction, comptages avant et après identiques.
-- MODIFIE DES DONNÉES EXISTANTES : NON à l'installation. L'installation ne pose AUCUNE règle et ne déplace RIEN.
-- CE QUI S'AFFICHE PEUT CHANGER : seulement après la pose d'une règle (les lignes pas encore reliées et les fiches sans ligne le voient tout de suite).
--
-- LE DÉFAUT : un libellé qui change à chaque livraison (une date, un numéro de bon, un chantier écrit dedans) crée une fiche article neuve à chaque fois.
-- LA RÈGLE (regle_fiche_pour, le SEUL endroit qui dit si elle s'applique) : le libellé normalisé contient le morceau, aucun morceau « sauf », unité dans la liste ('' = sans unité).
--   Elle passe AVANT la référence. La fiche d'arrivée est LA fiche sans référence du fournisseur à la désignation et l'unité de la règle (créée à la première ligne au besoin).
--   La ligne garde toujours son libellé, son unité, sa référence lue, sa quantité, son prix et son montant : seule la fiche change.
-- QUI LA SUIT : article_pour_ligne (donc arrivée, acceptation, relecture, correction) ; v_lignes_prix_reference et v_avoirs_envisageables pour les lignes pas encore reliées
--   (fiche_de_regle) ; v_articles_rejetes_seulement (les fiches du même produit sans aucune ligne en cours ne sont plus listées, tant que la règle est en vigueur).
--
-- LIMITES CONNUES :
--   essayer_rattrapage_liens_arrivee (114) : son estimation « articles à créer » ignore les règles de fiche ;
--   la relecture par le code (serveur) prédit qu'une fiche sans référence n'est jamais « retrouvée » : la base la retrouvera (prédiction trop prudente, jamais fausse dans l'autre sens) ;
--   les mémoires des catégories, des comptes et du « pas de bon » ont pour clé le LIBELLÉ de la ligne : la règle ne les change pas, elles continuent d'apprendre libellé par libellé.
--
-- Gestes du propriétaire (compte propriétaire, une transaction, app.espace_id posé, essai à blanc scripts/247-essai.sql montré, accord et sauvegarde avant sur une vraie base) :
--   poser une règle (ne regroupe rien) : select public.poser_regle_fiche('<fournisseur>', '<morceau>', array['<sauf>'], array['<unité>', ''], '<désignation de la fiche>', '<unité de la fiche>', 'migration');
--   regrouper l'existant               : scripts/247-regrouper.sql              (select public.regrouper_par_regle('<règle>', 'migration');)
--   revenir en arrière, DANS CET ORDRE : scripts/247-revenir-regroupement.sql   (retirer_regle_fiche, PUIS defaire_regroupement_regle : qui refuse tant que la règle est en vigueur)
--   Attention : defaire_regroupement_fiches(null, …) de 244 défait AUSSI les regroupements faits par une règle.
--
-- MIGRATION DEMANDÉE (refus clair sinon) : 244 (et donc 243, 073, 104, 114). Rejouable. APRÈS UN REJEU DE 005, 073 (ou 073-revenir), 114, 155, 229, 244
-- ou de leurs retours arrière : REJOUER 247 (ils remettent l'ancien texte sans prévenir). APRÈS UN REJEU DE 007 (droits) : REJOUER 247.
-- Retour arrière de la migration : scripts/247-revenir.sql (refuse tant qu'un regroupement par règle n'est pas défait).
-- Absent chez les clients de la plateforme (pas de base de données). Prouvée par le test 247_regle_fiche.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.achats_regroupements_fiches') is null or to_regprocedure('public.defaire_regroupement_fiches(uuid, text, boolean)') is null then
    raise exception '247 demande la migration 244 (regroupement des fiches)';
  end if;
end $$;

do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La table des règles (désactiver = archiver, jamais effacer)
create table if not exists public.achats_regles_fiche (
  id uuid primary key default gen_random_uuid(),
  fournisseur_id uuid not null,
  contient text not null,                    -- le morceau cherché dans le libellé, déjà normalisé
  sauf text[] not null default '{}',         -- morceaux normalisés qui excluent la ligne
  unites text[] not null,                    -- unités normalisées admises ; '' = sans unité
  designation_fiche text not null,           -- la fiche d'arrivée, désignée par sa désignation et son unité
  unite_fiche text not null
);
select public.poser_socle('achats_regles_fiche');
alter table public.achats_regles_fiche drop constraint if exists achats_regles_fiche_fournisseur_fk;
alter table public.achats_regles_fiche add constraint achats_regles_fiche_fournisseur_fk foreign key (espace_id, fournisseur_id) references public.fournisseurs (espace_id, id);
select public.poser_contrainte_liste('achats_regles_fiche', 'achats_regles_fiche_contient_forme', 'contient = public.normaliser_texte(contient) and char_length(contient) >= 4');
select public.poser_contrainte_liste('achats_regles_fiche', 'achats_regles_fiche_unites_forme', 'cardinality(unites) >= 1 and array_position(unites, null) is null');
select public.poser_contrainte_liste('achats_regles_fiche', 'achats_regles_fiche_sauf_forme', 'array_position(sauf, null) is null and array_position(sauf, '''') is null');
select public.poser_contrainte_liste('achats_regles_fiche', 'achats_regles_fiche_designation_forme', 'char_length(btrim(designation_fiche)) between 1 and 500');
create unique index if not exists achats_regles_fiche_en_vigueur_unique on public.achats_regles_fiche (espace_id, fournisseur_id, contient) where archive_le is null;
create index if not exists achats_regles_fiche_fournisseur_idx on public.achats_regles_fiche (espace_id, fournisseur_id) where archive_le is null;
comment on table public.achats_regles_fiche is 'Les règles de fiche : chez ce fournisseur, un libellé qui contient un morceau (sauf d''autres), dans ces unités, va sur telle fiche article. Une règle retirée est archivée, jamais effacée.';
comment on column public.achats_regles_fiche.fournisseur_id is 'Le fournisseur de la règle.';
comment on column public.achats_regles_fiche.contient is 'Le morceau cherché dans le libellé de la ligne, normalisé (4 caractères au moins).';
comment on column public.achats_regles_fiche.sauf is 'Les morceaux qui excluent une ligne, normalisés.';
comment on column public.achats_regles_fiche.unites is 'Les unités admises, normalisées ; une chaîne vide veut dire « sans unité ».';
comment on column public.achats_regles_fiche.designation_fiche is 'La désignation de la fiche d''arrivée.';
comment on column public.achats_regles_fiche.unite_fiche is 'L''unité de la fiche d''arrivée.';

-- ------------------------------------------------------------------ 2. LA seule fonction qui dit si une règle s'applique (la plus ancienne si deux)
create or replace function public.regle_fiche_pour(p_four uuid, p_designation_normalisee text, p_unite_normalisee text)
returns setof public.achats_regles_fiche
language plpgsql stable rows 1
set search_path = public, pg_temp as $$
begin
  if p_four is null or p_designation_normalisee is null then return; end if;   -- appelée ligne par ligne dans des vues : on sort tout de suite
  return query
    select g.* from public.achats_regles_fiche g
     where g.espace_id = public.espace_courant() and g.fournisseur_id = p_four and g.archive_le is null
       and strpos(p_designation_normalisee, g.contient) > 0
       and not exists (select 1 from unnest(g.sauf) s(morceau) where strpos(p_designation_normalisee, s.morceau) > 0)
       and coalesce(p_unite_normalisee, '') = any (g.unites)
     order by g.cree_le, g.id
     limit 1;
end $$;
comment on function public.regle_fiche_pour(uuid, text, text) is 'La règle de fiche en vigueur qui s''applique à un libellé et une unité chez un fournisseur, ou rien. Le seul endroit qui le dit.';

-- La fiche d'arrivée pour une ligne PAS ENCORE RELIÉE (vues) : vide sans règle ; un identifiant nul si la règle s'applique mais que sa fiche n'existe pas encore.
create or replace function public.fiche_de_regle(p_four uuid, p_designation_normalisee text, p_unite_normalisee text) returns uuid
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_regle public.achats_regles_fiche%rowtype; v_id uuid;
begin
  if p_four is null then return null; end if;
  select * into v_regle from public.regle_fiche_pour(p_four, p_designation_normalisee, p_unite_normalisee);
  if not found then return null; end if;
  select a.id into v_id from public.articles_fournisseur a
   where a.fournisseur_id = p_four and a.reference_normalisee is null
     and a.designation_normalisee = public.normaliser_texte(v_regle.designation_fiche) and a.unite_normalisee = public.normaliser_unite(v_regle.unite_fiche);
  return coalesce(v_id, '00000000-0000-0000-0000-000000000000'::uuid);
end $$;
comment on function public.fiche_de_regle(uuid, text, text) is 'La fiche désignée par la règle de fiche d''une ligne pas encore reliée : vide sans règle, identifiant nul si la fiche n''existe pas encore.';

-- ------------------------------------------------------------------ 3. article_pour_ligne : 073 mot pour mot, plus le bloc « 247 »
create or replace function public.article_pour_ligne(p_four uuid, p_ref_fournisseur text, p_designation text, p_unite text,
                                                     p_designation_normalisee text, p_unite_normalisee text, p_qui text, p_qui_id uuid)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_ref text := public.reference_utile(p_four, p_ref_fournisseur, p_designation_normalisee); v_art uuid;
  v_ref_ecrite text;
  v_regle public.achats_regles_fiche%rowtype;   -- 247
begin
  -- 247 : début. La règle de fiche du fournisseur passe AVANT la référence : la ligne choisit sa fiche comme une ligne sans référence, à la désignation et l'unité de la règle.
  -- La ligne elle-même ne change pas.
  select * into v_regle from public.regle_fiche_pour(p_four, p_designation_normalisee, p_unite_normalisee);
  if found then
    v_ref := null;
    p_ref_fournisseur := null;
    p_designation := v_regle.designation_fiche;
    p_unite := nullif(v_regle.unite_fiche, '');
    p_designation_normalisee := public.normaliser_texte(v_regle.designation_fiche);
    p_unite_normalisee := public.normaliser_unite(v_regle.unite_fiche);
  end if;
  -- 247 : fin.
  v_ref_ecrite := case when v_ref is not null then p_ref_fournisseur end;
  if v_ref is not null then
    select a.id into v_art from public.articles_fournisseur a where a.fournisseur_id = p_four and a.reference_normalisee = v_ref;
  else
    select a.id into v_art from public.articles_fournisseur a
      where a.fournisseur_id = p_four and a.reference_normalisee is null
        and a.designation_normalisee = p_designation_normalisee and a.unite_normalisee = p_unite_normalisee;
  end if;
  if v_art is not null then return v_art; end if;
  insert into public.articles_fournisseur (fournisseur_id, reference, designation, unite)
  values (p_four, v_ref_ecrite, p_designation, p_unite)
  on conflict do nothing
  returning id into v_art;
  if v_art is not null then
    perform public.journaliser_modification('articles_fournisseur', v_art, 'creation', p_qui, p_qui_id, null,
      jsonb_build_object('fournisseur_id', p_four, 'reference', v_ref_ecrite, 'designation', p_designation, 'unite', p_unite));
    return v_art;
  end if;
  if v_ref is not null then   -- filet : une autre transaction l'a créé entre-temps
    select a.id into v_art from public.articles_fournisseur a where a.fournisseur_id = p_four and a.reference_normalisee = v_ref;
  else
    select a.id into v_art from public.articles_fournisseur a
      where a.fournisseur_id = p_four and a.reference_normalisee is null
        and a.designation_normalisee = p_designation_normalisee and a.unite_normalisee = p_unite_normalisee;
  end if;
  return v_art;
end $$;

-- ------------------------------------------------------------------ 4. Les vues de prix (lignes pas encore reliées) : seul le choix de la fiche change, dans la définition en place
do $$
declare v_vue text; v_def text;
  c_avant constant text := 'COALESCE(l.article_fournisseur_id, ab.id) AS article_fournisseur_id';
  c_apres constant text := 'COALESCE(l.article_fournisseur_id, fiche_de_regle(fs.id, l.designation_normalisee, l.unite_normalisee), ab.id) AS article_fournisseur_id';
begin
  perform set_config('search_path', 'public, pg_temp', true);
  foreach v_vue in array array['v_lignes_prix_reference', 'v_avoirs_envisageables'] loop
    if to_regclass('public.' || v_vue) is null then continue; end if;   -- retirée par un retour arrière
    v_def := pg_get_viewdef(('public.' || v_vue)::regclass);
    if strpos(v_def, c_apres) > 0 then continue; end if;
    if strpos(v_def, c_avant) = 0 then
      raise exception '247 : la vue % n''a pas la forme attendue', v_vue;
    end if;
    execute format('create or replace view public.%I with (security_invoker = true) as %s', v_vue, replace(v_def, c_avant, c_apres));
  end loop;
end $$;

-- ------------------------------------------------------------------ 5. Regrouper l'existant par règle, et les gestes du propriétaire
do $$ begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.achats_regroupements_fiches'::regclass and attname = 'regle_id' and not attisdropped) then
    perform set_config('lock_timeout', '5s', true);
    alter table public.achats_regroupements_fiches add column regle_id uuid;
  end if;
end $$;
alter table public.achats_regroupements_fiches drop constraint if exists achats_regroupements_regle_fk;
alter table public.achats_regroupements_fiches add constraint achats_regroupements_regle_fk foreign key (espace_id, regle_id) references public.achats_regles_fiche (espace_id, id);
create index if not exists achats_regroupements_regle_idx on public.achats_regroupements_fiches (espace_id, regle_id);
comment on column public.achats_regroupements_fiches.regle_id is 'La règle de fiche qui a fait ce regroupement ; vide pour les regroupements de 244.';

create or replace function public.poser_regle_fiche(p_four uuid, p_contient text, p_sauf text[], p_unites text[], p_designation_fiche text, p_unite_fiche text, p_qui text)
returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui_avant text := coalesce(current_setting('app.utilisateur', true), '');
  v_contient text := public.normaliser_texte(p_contient);
  v_sauf text[]; v_unites text[]; v_id uuid;
begin
  perform public.espace_obligatoire();
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then raise exception 'Règle de fiche : l''identité (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire'; end if;
  if char_length(v_contient) < 4 then raise exception 'Règle de fiche : le morceau cherché doit faire 4 caractères au moins' using errcode = 'P0001', detail = 'contient_trop_court'; end if;
  if cardinality(coalesce(p_unites, '{}')) = 0 then raise exception 'Règle de fiche : au moins une unité ('''' pour « sans unité »)' using errcode = 'P0001', detail = 'unites_obligatoires'; end if;
  if char_length(btrim(coalesce(p_designation_fiche, ''))) = 0 then raise exception 'Règle de fiche : la désignation de la fiche est obligatoire' using errcode = 'P0001', detail = 'fiche_obligatoire'; end if;
  select coalesce(array_agg(distinct public.normaliser_texte(x.v)) filter (where public.normaliser_texte(x.v) <> ''), '{}') into v_sauf from unnest(coalesce(p_sauf, '{}')) x(v);
  select array_agg(distinct public.normaliser_unite(x.v)) into v_unites from unnest(p_unites) x(v);
  perform 1 from public.fournisseurs f where f.id = p_four and f.espace_id = public.espace_courant() for update;
  if not found then raise exception 'Règle de fiche : fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable'; end if;
  if exists (select 1 from public.achats_regles_fiche g where g.fournisseur_id = p_four and g.contient = v_contient and g.archive_le is null) then
    raise exception 'Règle de fiche : une règle en vigueur cherche déjà ce morceau chez ce fournisseur' using errcode = 'P0001', detail = 'regle_existe';
  end if;
  perform set_config('app.utilisateur', 'migration', true);
  insert into public.achats_regles_fiche (fournisseur_id, contient, sauf, unites, designation_fiche, unite_fiche)
  values (p_four, v_contient, v_sauf, v_unites, btrim(p_designation_fiche), btrim(coalesce(p_unite_fiche, '')))
  returning id into v_id;
  perform public.journaliser_modification('achats_regles_fiche', v_id, 'creation', p_qui, null, null,
    jsonb_build_object('motif', 'regle de fiche posee', 'fournisseur_id', p_four, 'contient', v_contient, 'sauf', v_sauf, 'unites', v_unites));
  perform set_config('app.utilisateur', v_qui_avant, true);
  return v_id;
end $$;
comment on function public.poser_regle_fiche(uuid, text, text[], text[], text, text, text) is 'Geste du propriétaire : poser une règle de fiche (entrées normalisées). Ne regroupe rien.';

create or replace function public.retirer_regle_fiche(p_regle uuid, p_qui text) returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui_avant text := coalesce(current_setting('app.utilisateur', true), ''); v_r public.achats_regles_fiche%rowtype;
begin
  perform public.espace_obligatoire();
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then raise exception 'Règle de fiche : l''identité (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire'; end if;
  select * into v_r from public.achats_regles_fiche g where g.id = p_regle and g.espace_id = public.espace_courant() for update;
  if not found then raise exception 'Règle de fiche : règle inconnue' using errcode = 'P0001', detail = 'regle_inconnue'; end if;
  if v_r.archive_le is not null then return false; end if;
  perform set_config('app.utilisateur', 'migration', true);
  update public.achats_regles_fiche set archive_le = now(), archive_par = p_qui where id = p_regle;
  perform public.journaliser_modification('achats_regles_fiche', p_regle, 'modification', p_qui, null, null, jsonb_build_object('motif', 'regle de fiche retiree'));
  perform set_config('app.utilisateur', v_qui_avant, true);
  return true;
end $$;
comment on function public.retirer_regle_fiche(uuid, text) is 'Geste du propriétaire : retirer (archiver) une règle de fiche. Rend faux si elle l''était déjà. Ne déplace rien.';

create or replace function public.regrouper_par_regle(p_regle uuid, p_qui text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_espace text := public.espace_obligatoire();
  v_regle public.achats_regles_fiche%rowtype;
  v_groupe uuid := gen_random_uuid(); v_arrivee uuid; v_cible uuid; v_lien_avant uuid; v_lien_apres uuid; l record; r record; v_raison text;
  v_qui_avant text := coalesce(current_setting('app.utilisateur', true), '');
  v_n integer := 0; v_touchees uuid[] := '{}'; v_laissees jsonb := '[]'::jsonb;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then raise exception 'Regroupement : l''identité (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire'; end if;
  select * into v_regle from public.achats_regles_fiche g where g.id = p_regle and g.espace_id = v_espace;
  if not found then raise exception 'Regroupement : règle inconnue' using errcode = 'P0001', detail = 'regle_inconnue'; end if;
  perform pg_advisory_xact_lock(hashtextextended('articles:' || v_regle.fournisseur_id::text, 0));
  select * into v_regle from public.achats_regles_fiche g where g.id = p_regle for share;   -- relue sous le verrou
  if v_regle.archive_le is not null then raise exception 'Regroupement : cette règle est retirée' using errcode = 'P0001', detail = 'regle_archivee'; end if;

  select a.id into v_arrivee from public.articles_fournisseur a
   where a.fournisseur_id = v_regle.fournisseur_id and a.reference_normalisee is null
     and a.designation_normalisee = public.normaliser_texte(v_regle.designation_fiche) and a.unite_normalisee = public.normaliser_unite(v_regle.unite_fiche);
  if v_arrivee is not null and public.article_avec_decisions(v_arrivee) then
    return jsonb_build_object('groupe', null, 'fiche', v_arrivee, 'lignes_deplacees', 0, 'laissees', '[]'::jsonb, 'raison', 'fiche_arrivee_decidee');
  end if;
  perform set_config('app.utilisateur', 'migration', true);

  for l in
    select x.id, x.facture_id, x.article_fournisseur_id as de, x.reference_fournisseur, x.designation, x.unite, x.designation_normalisee, x.unite_normalisee,
           (a.code_fourre_tout is not null or coalesce(a.vraie_reference, false) or coalesce(a.laisse_tel_quel, false)) as protegee
      from public.articles_fournisseur a
      join public.lignes_facture x on x.article_fournisseur_id = a.id
     cross join lateral public.regle_fiche_pour(a.fournisseur_id, x.designation_normalisee, x.unite_normalisee) g
     where a.fournisseur_id = v_regle.fournisseur_id and g.id = p_regle and a.id is distinct from v_arrivee
     order by x.facture_id, x."position"
  loop
    v_raison := case
      when not public.ligne_deplacable(l.id, l.facture_id) then case
        when public.statut_de_facture(l.facture_id) not in ('a_valider', 'acceptee') then 'facture_pas_en_cours'
        when exists (select 1 from public.contestations c where c.ligne_id = l.id) then 'contestee'
        when exists (select 1 from public.decisions_hausses d where d.ligne_origine_id = l.id) then 'decision_sur_la_ligne'
        else 'corrigee' end
      when l.protegee then 'fiche_protegee'
      when public.article_avec_decisions(l.de) then 'fiche_decidee' end;
    if v_raison is not null then
      v_laissees := v_laissees || jsonb_build_object('ligne', l.id, 'fiche', l.de, 'raison', v_raison);
      continue;
    end if;
    -- article_pour_ligne applique la règle : la fiche d'arrivée est trouvée, ou créée à la première ligne.
    v_cible := public.article_pour_ligne(v_regle.fournisseur_id, l.reference_fournisseur, l.designation, l.unite, l.designation_normalisee, l.unite_normalisee, p_qui, null);
    continue when v_cible is null or v_cible = l.de;
    v_arrivee := v_cible;
    select y.id into v_lien_avant from public.lignes_facture_articles y where y.ligne_id = l.id and y.archive_le is null;
    -- Exception de 004 : le rattachement fait par la base sur une facture acceptée.
    perform set_config('app.rattachement_interne', l.facture_id::text, true);
    perform public.lier_ligne_article(l.id, v_cible);
    perform set_config('app.rattachement_interne', '', true);
    select y.id into v_lien_apres from public.lignes_facture_articles y where y.ligne_id = l.id and y.archive_le is null;
    insert into public.achats_regroupements_fiches (groupe, genre, fiche_gardee_id, ligne_id, fiche_origine_id, fiche_id, lien_ancien_id, lien_nouveau_id, regle_id)
    values (v_groupe, 'ligne', v_cible, l.id, l.de, v_cible, v_lien_avant, v_lien_apres, p_regle);
    v_n := v_n + 1;
    v_touchees := v_touchees || l.de || v_cible;
  end loop;

  for r in select distinct u.a from unnest(v_touchees) u(a) order by 1 loop
    perform public.journaliser_modification('articles_fournisseur', r.a, 'modification', p_qui, null, null,
      jsonb_build_object('motif', 'regroupement par règle', 'groupe', v_groupe, 'regle', p_regle, 'fiche_gardee', v_arrivee,
        'lignes_parties', (select count(*) from public.achats_regroupements_fiches j where j.groupe = v_groupe and j.fiche_origine_id = r.a),
        'lignes_arrivees', (select count(*) from public.achats_regroupements_fiches j where j.groupe = v_groupe and j.fiche_id = r.a)));
    if to_regprocedure('public.refaire_carnets_article(uuid)') is not null then perform public.refaire_carnets_article(r.a); end if;
  end loop;
  perform set_config('app.utilisateur', v_qui_avant, true);
  return jsonb_build_object('groupe', case when v_n > 0 then v_groupe end, 'fiche', v_arrivee, 'lignes_deplacees', v_n, 'laissees', v_laissees);
end $$;
comment on function public.regrouper_par_regle(uuid, text) is 'Geste du propriétaire : amener sur la fiche d''une règle les lignes déjà reliées ailleurs. Rend les lignes laissées avec leur raison.';

create or replace function public.defaire_regroupement_regle(p_regle uuid, p_qui text, p_malgre_decisions boolean default false) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_espace text := public.espace_obligatoire(); v_r public.achats_regles_fiche%rowtype; g record; v jsonb;
  v_lignes integer := 0; v_laisses jsonb := '[]'::jsonb; v_arretes jsonb := '[]'::jsonb;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then raise exception 'Regroupement : l''identité (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire'; end if;
  select * into v_r from public.achats_regles_fiche x where x.id = p_regle and x.espace_id = v_espace;
  if not found then raise exception 'Regroupement : règle inconnue' using errcode = 'P0001', detail = 'regle_inconnue'; end if;
  if v_r.archive_le is null then
    raise exception 'Regroupement : la règle est encore en vigueur. La retirer d''abord (retirer_regle_fiche), sinon les lignes reviendraient sur la fiche unique.'
      using errcode = 'P0001', detail = 'regle_en_vigueur';
  end if;
  for g in select j.groupe from public.achats_regroupements_fiches j where j.espace_id = v_espace and j.regle_id = p_regle and j.defait_le is null
            group by j.groupe order by max(j.rang) desc loop
    v := public.defaire_regroupement_fiches(g.groupe, p_qui, p_malgre_decisions);
    v_lignes := v_lignes + (v ->> 'lignes_rendues')::int;
    v_laisses := v_laisses || (v -> 'laisses');
    v_arretes := v_arretes || (v -> 'arretes');
  end loop;
  return jsonb_build_object('lignes_rendues', v_lignes, 'laisses', v_laisses, 'arretes', v_arretes);
end $$;
comment on function public.defaire_regroupement_regle(uuid, text, boolean) is 'Geste du propriétaire : défaire les regroupements d''une règle RETIRÉE (et eux seuls). Refuse tant que la règle est en vigueur.';

-- ------------------------------------------------------------------ 6. Les droits (à CHAQUE passage) : les règles se lisent, tout le reste est au propriétaire
revoke all on public.achats_regles_fiche from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.achats_regles_fiche to porte, robot_reflets, indicateurs;
revoke all on function public.regle_fiche_pour(uuid, text, text), public.fiche_de_regle(uuid, text, text) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.regle_fiche_pour(uuid, text, text), public.fiche_de_regle(uuid, text, text) to porte, robot_reflets, indicateurs;
grant execute on function public.normaliser_texte(text), public.normaliser_unite(text) to porte, robot_reflets, indicateurs;
revoke all on function public.poser_regle_fiche(uuid, text, text[], text[], text, text, text), public.retirer_regle_fiche(uuid, text), public.regrouper_par_regle(uuid, text),
  public.defaire_regroupement_regle(uuid, text, boolean) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke all on public.v_articles_rejetes_seulement from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_articles_rejetes_seulement to porte;

-- ------------------------------------------------------------------ 7. Registre et mode d'emploi
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('achats_regles_fiche', 'source', null, null, false, 'Les règles qui envoient sur une seule fiche article les lignes d''un fournisseur dont le libellé change à chaque fois.',
   'Une règle en vigueur par fournisseur et morceau cherché ; une règle retirée est archivée.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier, archive_le = null;
select public.poser_liste_tables_journal();
do $$ begin
  perform public.poser_listes_socle('achats_regles_fiche'); perform public.poser_par_ou('achats_regles_fiche'); perform public.poser_id_fige('achats_regles_fiche');
end $$;
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Ces règles sont posées par le propriétaire, après un essai à blanc.'
 where objet = 'achats_regles_fiche' and espace_id = public.espace_courant();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select 'achats_regles_fiche', c, 'saisi', 'non', 'Posé par le propriétaire : il ne se modifie pas ici.', true
  from unnest(array['fournisseur_id', 'contient', 'sauf', 'unites', 'designation_fiche', 'unite_fiche', 'archive_le']) c
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
values ('achats_regroupements_fiches', 'regle_id', 'saisi', 'non', 'Écrit par le regroupement des fiches : il ne se modifie pas.', true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

-- ------------------------------------------------------------------ 8. La liste des fiches : 244 mot pour mot, plus les fiches sans ligne que les règles remplacent
-- (en dernier : la vue retient les colonnes de la table des règles, toutes posées à ce point, et se rejoue à l'identique).
create or replace view public.v_articles_rejetes_seulement with (security_invoker = true) as
with dernieres as (
  select distinct on (d.facture_id) d.facture_id, d.decision from public.factures_decisions d order by d.facture_id, d.rang desc)
select a.article_fournisseur_id
  from public.lignes_facture_articles a
  join public.lignes_facture_lues l on l.id = a.ligne_id and l.archive_le is null
  left join dernieres x on x.facture_id = l.facture_id
 where a.archive_le is null
 group by a.article_fournisseur_id
having bool_and(x.decision is not distinct from 'refuser')
union
select f.id
  from public.articles_fournisseur f
 where exists (select 1 from public.achats_regroupements_fiches j where j.fiche_origine_id = f.id or j.fiche_id = f.id)
   and not exists (select 1 from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id and l.archive_le is null
                    where a.article_fournisseur_id = f.id and a.archive_le is null)
union
-- 247 : une fiche dont la désignation et l'unité tombent sous une règle en vigueur, autre que la fiche d'arrivée, et sans aucune ligne en cours.
select f.id
  from (select a.id, a.fournisseur_id, a.reference_normalisee, a.designation_normalisee, a.unite_normalisee
          from public.articles_fournisseur a
         where a.fournisseur_id in (select g.fournisseur_id from public.achats_regles_fiche g where g.archive_le is null) offset 0) f   -- sans règle : rien n'est calculé
 cross join lateral public.regle_fiche_pour(f.fournisseur_id, f.designation_normalisee, f.unite_normalisee) r
 where not (f.reference_normalisee is null and f.designation_normalisee = public.normaliser_texte(r.designation_fiche)
            and f.unite_normalisee = public.normaliser_unite(r.unite_fiche))
   and not exists (select 1 from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id and l.archive_le is null
                    where a.article_fournisseur_id = f.id and a.archive_le is null);
comment on view public.v_articles_rejetes_seulement is 'Les articles cachés de la liste : toutes leurs lignes sont sur des factures rejetées, un regroupement les a vidés, ou une règle de fiche les remplace. Rien n''est effacé.';

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
