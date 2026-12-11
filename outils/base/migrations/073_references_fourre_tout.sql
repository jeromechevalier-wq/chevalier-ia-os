-- 073 : un code FOURRE-TOUT imprimé dans la colonne référence n'est pas une référence (08/12/2026). PAS ENCORE INSTALLÉE.
--
-- Le défaut : certains fournisseurs impriment le même code court (« 9 », un code de gamme) sur des dizaines de produits différents. article_pour_ligne (005)
-- les fondait en UN article, nommé d'après la première désignation : prix mélangés, fausses hausses.
--
-- La règle (reference_utile) : la référence ne compte pas, et la ligne se groupe par désignation et unité, quand, une fois normalisée,
--   a. elle fait UN ou DEUX CHIFFRES, sauf s'il existe chez ce fournisseur un article qui porte ce code ET qui a la même désignation, ou qui est déclaré
--      « vraie référence », ou qui a été « laissé tel quel » à l'installation (il garde sa référence et continue de recevoir ses lignes), ou si le code
--      est déclaré vrai sur le fournisseur (code qui n'avait pas encore d'article) ; ou
--   b. le code a été écarté POUR CE FOURNISSEUR (colonne articles_fournisseur.code_fourre_tout).
-- Aucune règle automatique sur les LETTRES, même une seule : ce peut être un vrai produit dont la désignation change à chaque ligne (n° de bon de
-- livraison, date, chantier). Les lettres s'écartent à la main, après avoir regardé les lignes (scripts/073-candidats.sql, lisible AVANT l'installation).
--
-- UN ARTICLE QUI PORTE DES DÉCISIONS (hausse, « à négocier », prix négocié, contestation) N'EST PAS RÉPARTI : une décision ne dit pas de quel produit elle
-- parlait et ne se modifie pas ; la séparer la laisserait sur le mauvais produit. Il reste exactement comme avant (il reçoit toujours tout son code) :
-- c'est une marque FIXE (laisse_tel_quel), posée à l'installation (ou à la réinstallation après 073-revenir) seulement. Une décision prise ENSUITE ne
-- change rien à la règle.
-- Le propriétaire peut le répartir quand même, en le disant : ecarter_code_fourre_tout(..., true) ; les décisions restent alors sur l'ancien article.
--
-- Gestes du propriétaire (compte propriétaire, une transaction, app.espace_id posé, accord et sauvegarde avant sur une vraie base) :
--   écarter un code        : select public.ecarter_code_fourre_tout('<fournisseur>', '<code>', 'migration');
--   « c'est une vraie référence », ou revenir sur un code écarté : select public.declarer_vraie_reference('<fournisseur>', '<code>', 'migration');
--   protéger des codes AVANT l'installation (même séance que ce fichier) : set app.vraies_references = '<fournisseur>:<code>,<fournisseur>:<code>';
--   revenir sur TOUTE la migration : scripts/073-revenir.sql.
--
-- Les lignes DÉJÀ enregistrées (ecarter_code_fourre_tout, appelée ici pour la règle a) : RIEN n'est effacé.
--   - à l'installation, seuls les codes d'un ou deux chiffres portés par AU MOINS 3 désignations différentes, sans décision et non protégés, sont repris ;
--   - l'ancien article GARDE son identifiant, donc son rapprochement, son journal et son nom court ; il devient l'article sans référence de SA désignation ;
--     le code reste écrit dans code_fourre_tout ;
--   - les lignes d'une autre désignation (ou unité) changent d'article : l'ancien lien est archivé, un nouveau est ajouté ;
--   - restent sur l'ancien article : les lignes des factures refusées ;
--   - s'il existe déjà un article sans référence de la même désignation et unité, TOUTES les lignes déplaçables le rejoignent (l'ancien garde sa référence) ;
--   - une ligne au journal par article traité : ancien état, lignes déplacées, décisions et rapprochement restés sur l'ancien article.
-- Les vues v_lignes_prix_reference (052) et v_avoirs_envisageables (066), qui retrouvent « à blanc » l'article d'une ligne pas encore reliée, suivent la
-- même règle. Rejouable. Après un rejeu de 005, 007, 051, 052, 066 ou scripts/052-revenir.sql : rejouer 073.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.relecture_remplacer_lignes(uuid, jsonb, text)') is null then
    raise exception '073 demande la migration 072';
  end if;
  if not exists (select 1 from pg_attribute where attrelid = 'public.articles_fournisseur'::regclass and attname = 'code_fourre_tout' and not attisdropped) then
    perform set_config('lock_timeout', '5s', true);
    alter table public.articles_fournisseur add column code_fourre_tout text;
  end if;
  if not exists (select 1 from pg_attribute where attrelid = 'public.articles_fournisseur'::regclass and attname = 'vraie_reference' and not attisdropped) then
    perform set_config('lock_timeout', '5s', true);
    alter table public.articles_fournisseur add column vraie_reference boolean;
  end if;
  if not exists (select 1 from pg_attribute where attrelid = 'public.articles_fournisseur'::regclass and attname = 'laisse_tel_quel' and not attisdropped) then
    perform set_config('lock_timeout', '5s', true);
    alter table public.articles_fournisseur add column laisse_tel_quel boolean;
  end if;
  if not exists (select 1 from pg_attribute where attrelid = 'public.fournisseurs'::regclass and attname = 'codes_courts_vrais' and not attisdropped) then
    perform set_config('lock_timeout', '5s', true);
    alter table public.fournisseurs add column codes_courts_vrais text[];
  end if;
  -- Installation (la règle n'est pas en place : première fois, ou après 073-revenir) ou simple rejeu ? À regarder AVANT de redéfinir reference_utile.
  perform set_config('app.installation_073',
    case when strpos(coalesce(pg_get_functiondef(to_regprocedure('public.reference_utile(uuid, text, text)')), ''), 'code_fourre_tout') > 0 then 'non' else 'oui' end, false);
end $$;
create index if not exists articles_fournisseur_code_fourre_tout on public.articles_fournisseur (espace_id, fournisseur_id, code_fourre_tout) where code_fourre_tout is not null;

-- Ces marques ne s'écrivent que par la migration et les deux gestes du propriétaire (même cadenas que les clés métier de 020).
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.articles_fournisseur'::regclass and tgname = 'ac_cle_metier_fourre_tout') then
    create trigger ac_cle_metier_fourre_tout before update on public.articles_fournisseur
      for each row execute function public.cle_metier_garde('toujours', 'code_fourre_tout', 'vraie_reference', 'laisse_tel_quel');
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.fournisseurs'::regclass and tgname = 'ac_cle_metier_codes_courts') then
    create trigger ac_cle_metier_codes_courts before update on public.fournisseurs
      for each row execute function public.cle_metier_garde('toujours', 'codes_courts_vrais');
  end if;
end $$;

-- Une personne a-t-elle déjà décidé quelque chose sur cet article ? (Le journal de négociation dépend toujours d'une décision.)
create or replace function public.article_avec_decisions(p_art uuid) returns boolean
language sql stable parallel safe
set search_path = public, pg_temp as $$
  select exists (select 1 from public.decisions_hausses d where d.article_fournisseur_id = p_art)
      or exists (select 1 from public.contestations c where c.article_fournisseur_id = p_art)
$$;
revoke all on function public.article_avec_decisions(uuid) from public;

-- La référence normalisée si elle désigne le produit de cette ligne, sinon null.
create or replace function public.reference_utile(p_four uuid, p_ref text, p_designation_normalisee text) returns text
language sql stable parallel safe
set search_path = public, pg_temp as $$
  select case
    when r is null then null
    when exists (select 1 from public.articles_fournisseur a where a.fournisseur_id = p_four and a.code_fourre_tout = r) then null
    when r ~ '^[0-9]{1,2}$'
         and not exists (select 1 from public.articles_fournisseur a
           where a.fournisseur_id = p_four and a.reference_normalisee = r
             and (a.designation_normalisee = p_designation_normalisee or a.vraie_reference or a.laisse_tel_quel))
         and not exists (select 1 from public.fournisseurs f where f.id = p_four and r = any (f.codes_courts_vrais)) then null
    else r end
  from (select public.normaliser_reference(p_ref) as r) x
$$;
revoke all on function public.reference_utile(uuid, text, text) from public;
grant execute on function public.reference_utile(uuid, text, text) to porte, robot_reflets, indicateurs;

-- 005 mot pour mot, deux retouches : reference_utile au lieu de normaliser_reference, et pas de référence écrite sur l'article quand elle ne compte pas.
create or replace function public.article_pour_ligne(p_four uuid, p_ref_fournisseur text, p_designation text, p_unite text,
                                                     p_designation_normalisee text, p_unite_normalisee text, p_qui text, p_qui_id uuid)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_ref text := public.reference_utile(p_four, p_ref_fournisseur, p_designation_normalisee); v_art uuid;
  v_ref_ecrite text;
begin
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

-- Écarter un code pour un fournisseur et répartir les lignes déjà reliées. Rend le nombre de lignes déplacées. Réservée au compte propriétaire.
-- Refuse un article qui porte des décisions, sauf p_malgre_decisions (les décisions restent alors sur l'ancien article : à relire).
create or replace function public.ecarter_code_fourre_tout(p_four uuid, p_code text, p_qui text, p_malgre_decisions boolean default false) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_code text := public.normaliser_reference(p_code);
  v_old public.articles_fournisseur%rowtype;
  v_jumeau uuid; v_art uuid; l record;
  v_qui_avant text := coalesce(current_setting('app.utilisateur', true), '');
  v_deplacees jsonb := '[]'::jsonb;
  v_n integer := 0;
begin
  if coalesce(current_setting('app.espace_id', true), '') = '' then
    raise exception 'Code fourre-tout : poser d''abord l''espace (set_config(''app.espace_id'', ''<espace>'', false))'
      using errcode = 'P0001', detail = 'espace_obligatoire';
  end if;
  if char_length(btrim(coalesce(p_qui, ''))) = 0 or v_code is null then
    raise exception 'Code fourre-tout : le code et l''identité (qui) sont obligatoires';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('articles:' || p_four::text, 0));
  select * into v_old from public.articles_fournisseur a where a.fournisseur_id = p_four and a.reference_normalisee = v_code for update;
  if not found then
    if exists (select 1 from public.articles_fournisseur a where a.fournisseur_id = p_four and a.code_fourre_tout = v_code) then return 0; end if;   -- déjà écarté
    raise exception 'Code fourre-tout : aucun article de ce fournisseur ne porte le code %', v_code using errcode = 'P0001', detail = 'code_inconnu';
  end if;
  if not coalesce(p_malgre_decisions, false) and public.article_avec_decisions(v_old.id) then
    raise exception 'Code fourre-tout : l''article « % » porte des décisions qui resteraient peut-être sur le mauvais produit. Les relire, puis ajouter « true » pour répartir quand même.', v_old.designation
      using errcode = 'P0001', detail = 'decisions_a_regarder';
  end if;
  -- Le cadenas des clés métier (020) laisse une migration réécrire la référence.
  perform set_config('app.utilisateur', 'migration', true);
  select a.id into v_jumeau from public.articles_fournisseur a
   where a.fournisseur_id = p_four and a.reference_normalisee is null
     and a.designation_normalisee = v_old.designation_normalisee and a.unite_normalisee = v_old.unite_normalisee;
  update public.articles_fournisseur
     set code_fourre_tout = v_code, vraie_reference = null, laisse_tel_quel = null, reference = case when v_jumeau is null then null else reference end
   where id = v_old.id;
  update public.fournisseurs set codes_courts_vrais = array_remove(codes_courts_vrais, v_code) where id = p_four and v_code = any (codes_courts_vrais);

  for l in
    select x.id, x.facture_id, x.reference_fournisseur, x.designation, x.unite, x.designation_normalisee, x.unite_normalisee
      from public.lignes_facture x
     where x.article_fournisseur_id = v_old.id
       and (v_jumeau is not null or x.designation_normalisee is distinct from v_old.designation_normalisee
            or x.unite_normalisee is distinct from v_old.unite_normalisee)
       and public.statut_de_facture(x.facture_id) in ('a_valider', 'acceptee')
       and not exists (select 1 from public.contestations c where c.ligne_id = x.id)
       and not exists (select 1 from public.decisions_hausses d where d.ligne_origine_id = x.id)
     order by x.facture_id, x."position"
  loop
    v_art := coalesce(
      case when l.designation_normalisee = v_old.designation_normalisee and l.unite_normalisee = v_old.unite_normalisee then v_jumeau end,
      public.article_pour_ligne(p_four, l.reference_fournisseur, l.designation, l.unite, l.designation_normalisee, l.unite_normalisee, p_qui, null));
    if v_art is null or v_art = v_old.id then continue; end if;
    -- Exception de 004 : le rattachement fait par la base sur une facture acceptée.
    perform set_config('app.rattachement_interne', l.facture_id::text, true);
    perform public.lier_ligne_article(l.id, v_art);
    perform set_config('app.rattachement_interne', '', true);
    v_deplacees := v_deplacees || jsonb_build_object('ligne_id', l.id, 'vers', v_art);
    v_n := v_n + 1;
  end loop;

  if v_n > 0 or v_old.code_fourre_tout is distinct from v_code then
    perform public.journaliser_modification('articles_fournisseur', v_old.id, 'modification', p_qui, null,
      jsonb_build_object('reference', v_old.reference, 'designation', v_old.designation, 'unite', v_old.unite),
      jsonb_build_object('motif', 'code fourre-tout ecarte', 'code', v_code, 'reference_retiree', v_jumeau is null, 'lignes_deplacees', v_deplacees,
        'lignes_restees', (select count(*) from public.lignes_facture x where x.article_fournisseur_id = v_old.id),
        'decisions_hausses', (select coalesce(jsonb_agg(d.id order by d.id), '[]'::jsonb) from public.decisions_hausses d
                               where d.article_fournisseur_id = v_old.id and d.archive_le is null),
        'contestations', (select count(*) from public.contestations c where c.article_fournisseur_id = v_old.id),
        'rapproche', exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = v_old.id)));
  end if;
  perform set_config('app.utilisateur', v_qui_avant, true);
  return v_n;
end $$;
revoke all on function public.ecarter_code_fourre_tout(uuid, text, text, boolean) from public, porte, robot_reflets, indicateurs;

-- « Ce code est une vraie référence » : protège un code court et, s'il avait été écarté, REVIENT EN ARRIÈRE (l'ancien article reprend sa référence, les
-- lignes de ce code reviennent chez lui, y compris celles arrivées depuis). Rend le nombre de lignes ramenées. Les articles créés entre-temps restent,
-- vides ; une ligne dont l'article actuel porte des décisions reste où elle est (comptée au journal). Réservée au compte propriétaire.
-- Un code d'un ou deux chiffres qui n'a PAS ENCORE d'article est noté sur le fournisseur (codes_courts_vrais) : ses prochaines lignes se groupent sous lui.
-- Les lignes déjà arrivées sous ce code sans article à lui ne bougent pas.
create or replace function public.declarer_vraie_reference(p_four uuid, p_code text, p_qui text) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_code text := public.normaliser_reference(p_code);
  v_art public.articles_fournisseur%rowtype;
  v_ecarte boolean; v_ref text; l record;
  v_qui_avant text := coalesce(current_setting('app.utilisateur', true), '');
  v_ramenees jsonb := '[]'::jsonb;
  v_n integer := 0;
  v_laissees integer := 0;
begin
  if coalesce(current_setting('app.espace_id', true), '') = '' then
    raise exception 'Vraie référence : poser d''abord l''espace (set_config(''app.espace_id'', ''<espace>'', false))'
      using errcode = 'P0001', detail = 'espace_obligatoire';
  end if;
  if char_length(btrim(coalesce(p_qui, ''))) = 0 or v_code is null then
    raise exception 'Vraie référence : le code et l''identité (qui) sont obligatoires';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('articles:' || p_four::text, 0));
  select * into v_art from public.articles_fournisseur a
   where a.fournisseur_id = p_four and (a.code_fourre_tout = v_code or a.reference_normalisee = v_code)
   order by (a.code_fourre_tout is not distinct from v_code) desc limit 1 for update;
  if not found then
    if v_code !~ '^[0-9]{1,2}$' or not exists (select 1 from public.fournisseurs f where f.id = p_four) then
      raise exception 'Vraie référence : aucun article de ce fournisseur ne porte le code %', v_code using errcode = 'P0001', detail = 'code_inconnu';
    end if;
    perform set_config('app.utilisateur', 'migration', true);
    update public.fournisseurs set codes_courts_vrais = array_append(codes_courts_vrais, v_code)
     where id = p_four and not coalesce(v_code = any (codes_courts_vrais), false);
    if found then
      perform public.journaliser_modification('fournisseurs', p_four, 'modification', p_qui, null, null, jsonb_build_object('motif', 'vraie reference', 'code', v_code));
    end if;
    perform set_config('app.utilisateur', v_qui_avant, true);
    return 0;
  end if;
  v_ecarte := v_art.code_fourre_tout is not distinct from v_code;
  v_ref := coalesce(v_art.reference,
    (select j.avant ->> 'reference' from public.journal_modifications j
      where j.table_nom = 'articles_fournisseur' and j.enregistrement_id = v_art.id and j.apres ->> 'motif' = 'code fourre-tout ecarte'
        and j.apres ->> 'code' = v_code and j.avant ->> 'reference' is not null
      order by j.id desc limit 1), v_code);
  perform set_config('app.utilisateur', 'migration', true);
  update public.articles_fournisseur set reference = v_ref, code_fourre_tout = null, vraie_reference = true where id = v_art.id;

  for l in
    select x.id, x.facture_id, a.id as de
      from public.lignes_facture x
      join public.articles_fournisseur a on a.id = x.article_fournisseur_id
     where a.fournisseur_id = p_four and a.id <> v_art.id and a.reference_normalisee is null
       and public.normaliser_reference(x.reference_fournisseur) = v_code
       and public.statut_de_facture(x.facture_id) in ('a_valider', 'acceptee')
     order by x.facture_id, x."position"
  loop
    if public.article_avec_decisions(l.de) then v_laissees := v_laissees + 1; continue; end if;
    perform set_config('app.rattachement_interne', l.facture_id::text, true);
    perform public.lier_ligne_article(l.id, v_art.id);
    perform set_config('app.rattachement_interne', '', true);
    v_ramenees := v_ramenees || jsonb_build_object('ligne_id', l.id, 'de', l.de);
    v_n := v_n + 1;
  end loop;

  if v_n > 0 or v_ecarte or v_art.vraie_reference is not true then
    perform public.journaliser_modification('articles_fournisseur', v_art.id, 'modification', p_qui, null,
      jsonb_build_object('reference', v_art.reference, 'code_fourre_tout', v_art.code_fourre_tout),
      jsonb_build_object('motif', 'vraie reference', 'code', v_code, 'reference', v_ref, 'lignes_ramenees', v_ramenees, 'lignes_laissees', v_laissees));
  end if;
  perform set_config('app.utilisateur', v_qui_avant, true);
  return v_n;
end $$;
revoke all on function public.declarer_vraie_reference(uuid, text, text) from public, porte, robot_reflets, indicateurs;

-- Les deux vues « à blanc » suivent la même règle : seul l'appel change, dans la définition en place.
do $$
declare v_vue text; v_def text;
begin
  perform set_config('search_path', 'public, pg_temp', true);
  foreach v_vue in array array['v_lignes_prix_reference', 'v_avoirs_envisageables'] loop
    if to_regclass('public.' || v_vue) is null then continue; end if;   -- retirée par un retour arrière
    v_def := pg_get_viewdef(('public.' || v_vue)::regclass);
    if strpos(v_def, 'reference_utile(fs.id, l.reference_fournisseur, l.designation_normalisee)') > 0 then continue; end if;
    if strpos(v_def, 'normaliser_reference(l.reference_fournisseur)') = 0 then
      raise exception '073 : la vue % n''a pas la forme attendue', v_vue;
    end if;
    execute format('create or replace view public.%I with (security_invoker = true) as %s', v_vue,
      replace(v_def, 'normaliser_reference(l.reference_fournisseur)', 'reference_utile(fs.id, l.reference_fournisseur, l.designation_normalisee)'));
  end loop;
end $$;

-- Les lignes déjà enregistrées : d'abord les codes protégés (app.vraies_references), puis les codes d'un ou deux chiffres portés par au moins
-- 3 désignations. Un espace à la fois (la sécurité par ligne vaut aussi pour le propriétaire).
do $$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), ''); r record;
  v_proteges text[] := array(select btrim(x) from unnest(string_to_array(coalesce(current_setting('app.vraies_references', true), ''), ',')) x where btrim(x) <> '');
  v_trouves text[] := '{}'; v_p text; v_four uuid; v_code text;
begin
  perform set_config('lock_timeout', '5s', true);
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    foreach v_p in array v_proteges loop
      v_four := split_part(v_p, ':', 1)::uuid;
      v_code := public.normaliser_reference(split_part(v_p, ':', 2));
      if exists (select 1 from public.articles_fournisseur a where a.espace_id = v_e and a.fournisseur_id = v_four and (a.reference_normalisee = v_code or a.code_fourre_tout = v_code)) then
        perform public.declarer_vraie_reference(v_four, v_code, 'migration');
        v_trouves := v_trouves || v_p;
      end if;
    end loop;
    -- La marque FIXE, à l'installation seulement : les codes courts qui portent déjà des décisions restent tels quels, pour toujours.
    if current_setting('app.installation_073', true) = 'oui' then
      update public.articles_fournisseur a set laisse_tel_quel = true
       where a.espace_id = v_e and a.reference_normalisee ~ '^[0-9]{1,2}$' and a.code_fourre_tout is null and a.vraie_reference is not true
         and a.laisse_tel_quel is not true and public.article_avec_decisions(a.id);
    end if;
    for r in select a.id, a.fournisseur_id, a.reference_normalisee as code
               from public.articles_fournisseur a
               join public.lignes_facture l on l.article_fournisseur_id = a.id
              where a.espace_id = v_e and a.code_fourre_tout is null and a.vraie_reference is not true and a.laisse_tel_quel is not true and a.reference_normalisee ~ '^[0-9]{1,2}$'
              group by a.id, a.fournisseur_id, a.reference_normalisee
             having count(distinct l.designation_normalisee) >= 3
              order by a.fournisseur_id, a.reference_normalisee loop
      -- (Sur un simple rejeu, un article qui a reçu des décisions depuis ne se répartit pas non plus, sans recevoir la marque.)
      if not public.article_avec_decisions(r.id) then
        perform public.ecarter_code_fourre_tout(r.fournisseur_id, r.code, 'migration');
      end if;
    end loop;
  end loop;
  -- Une faute de frappe dans la liste protégée ne doit pas passer sans bruit : tout est annulé (jouer en une transaction).
  if exists (select 1 from unnest(v_proteges) p where p <> all (v_trouves)) then
    raise exception '073 : app.vraies_references cite un code introuvable : %', (select string_agg(p, ', ') from unnest(v_proteges) p where p <> all (v_trouves));
  end if;
  perform set_config('app.espace_id', v_avant, true);
end $$;

select public.structure_debut();
select public.remplir_mode_emploi();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
values ('articles_fournisseur', 'code_fourre_tout', 'saisi', 'non', 'lu_sur_facture', true),
       ('articles_fournisseur', 'vraie_reference', 'saisi', 'non', 'lu_sur_facture', true),
       ('articles_fournisseur', 'laisse_tel_quel', 'saisi', 'non', 'lu_sur_facture', true),
       ('fournisseurs', 'codes_courts_vrais', 'saisi', 'non', 'lu_sur_facture', true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
  ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
