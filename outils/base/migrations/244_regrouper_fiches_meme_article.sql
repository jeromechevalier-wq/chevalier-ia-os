-- 244 : REGROUPER les fiches article d'un même produit, nées d'un numéro de bon ou d'une plaque rangés en référence (27/12/2026). PLAN : PAS ENCORE INSTALLÉE.
-- Installation SEULE, par son fichier, APRÈS 243 : sauvegarde avant, répétition à blanc, une transaction, comptages avant et après identiques.
-- L'INSTALLATION NE REGROUPE RIEN : elle n'appelle aucune des fonctions qu'elle pose. Aucune ligne n'est déplacée, aucune fiche modifiée.
--
-- UN GROUPE : les fiches d'un même fournisseur, de même désignation (normalisée) et de même unité (normalisée). LE PRIX N'ENTRE JAMAIS EN COMPTE.
--   « prouvé »     : les fiches dont la référence est vide ou ne compte plus À CAUSE DE 243 (bon cité, plaque), et dont toutes les lignes en cours sont dans le même cas.
--                    Une seule fiche « numéro de bon » est aussi un groupe (sa référence est retirée, sinon la livraison suivante en crée une neuve).
--   « à regarder » : mêmes fournisseur, désignation et unité, des références différentes sans preuve. Regroupé seulement en nommant CE groupe ; chaque référence est alors
--                    écartée pour ce fournisseur (ligne « proprietaire » dans achats_bons_cites, défaite par le retour arrière).
-- LA FICHE GARDÉE : celle sans référence de cette désignation si elle existe ; sinon la plus ancienne, dont la référence est retirée (notée au journal des regroupements).
-- CHAQUE LIGNE SUIT SA DÉSIGNATION ET SON UNITÉ, jamais celles de sa fiche : elle ne rejoint la fiche gardée que si les siennes sont les mêmes ; sinon, et si sa référence
--   ne compte pas, elle va sur la fiche de SA désignation (créée au besoin) ; sinon elle reste où elle est.
-- NE BOUGENT JAMAIS : les lignes des factures refusées, les lignes contestées, à l'origine d'une décision ou corrigées par une personne.
-- LAISSÉES DE CÔTÉ, avec la raison : fiche protégée (073 : code écarté, « vraie référence », « laissée telle quelle »), fiche qui porte une décision, fiche rangée dans un autre
--   article interne que la fiche gardée, à la suggestion refusée, ou d'une autre nature ; tout le groupe quand la fiche sans référence de la désignation est elle-même protégée ou décidée.
-- Les fiches vidées gardent leur référence et ne sont plus listées (ajoutées à v_articles_rejetes_seulement, comme les articles des seules factures rejetées). La fiche gardée garde
--   son identifiant, son nom court, sa nature et son article interne. La mémoire des catégories n'est pas réécrite.
--
-- Gestes du propriétaire (compte propriétaire, une transaction, app.espace_id posé, essai à blanc scripts/244-essai.sql montré, accord et sauvegarde avant sur une vraie base) :
--   tous les groupes prouvés de l'espace : scripts/244-regrouper.sql      (select public.regrouper_fiches_prouvees('migration');)
--   un seul groupe (« à regarder » compris) : select public.regrouper_groupe_fiches('<fournisseur>', '<désignation normalisée>', '<unité normalisée>', 'migration');
--   défaire : scripts/244-revenir-regroupement.sql  (select public.defaire_regroupement_fiches(null, 'migration');   ou l'identifiant d'un groupe)
--
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 243 (et donc 073, 104, 114). Rejouable. APRÈS UN REJEU DE 114 (ou de 114-revenir) : REJOUER 244 (la vue reprend son texte de 114).
-- APRÈS UN REJEU DE 007 (droits) : REJOUER 244. Retour arrière de la migration : scripts/244-revenir.sql (après avoir défait les regroupements si on les veut défaits).
-- Absent chez les clients de la plateforme (pas de base de données). Prouvée par le test 244_regrouper_fiches.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.achats_bons_cites') is null or to_regclass('public.v_articles_rejetes_seulement') is null or to_regprocedure('public.article_avec_decisions(uuid)') is null
     or to_regclass('public.lignes_facture_corrigees') is null or to_regclass('public.suggestions_refusees') is null then
    raise exception '244 demande les migrations 073, 075, 114 et 243';
  end if;
end $$;

do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Le journal des regroupements (ajout seul : on marque « défait », on n'efface pas)
create table if not exists public.achats_regroupements_fiches (
  id uuid primary key default gen_random_uuid(),
  rang bigint generated always as identity,
  groupe uuid not null,
  genre text not null,                   -- ligne (une ligne déplacée) | reference (référence retirée de la fiche gardée) | bon (référence écartée pour un groupe « à regarder »)
  fiche_gardee_id uuid not null,
  ligne_id uuid,
  fiche_origine_id uuid,
  fiche_id uuid,                         -- la fiche d'arrivée de la ligne (la fiche gardée, ou celle de sa propre désignation)
  lien_ancien_id uuid,
  lien_nouveau_id uuid,
  reference_retiree text,
  bon_id uuid,
  defait_le timestamptz
);
select public.poser_socle('achats_regroupements_fiches');
alter table public.achats_regroupements_fiches drop constraint if exists achats_regroupements_gardee_fk;
alter table public.achats_regroupements_fiches add constraint achats_regroupements_gardee_fk foreign key (espace_id, fiche_gardee_id) references public.articles_fournisseur (espace_id, id);
alter table public.achats_regroupements_fiches drop constraint if exists achats_regroupements_origine_fk;
alter table public.achats_regroupements_fiches add constraint achats_regroupements_origine_fk foreign key (espace_id, fiche_origine_id) references public.articles_fournisseur (espace_id, id);
alter table public.achats_regroupements_fiches drop constraint if exists achats_regroupements_fiche_fk;
alter table public.achats_regroupements_fiches add constraint achats_regroupements_fiche_fk foreign key (espace_id, fiche_id) references public.articles_fournisseur (espace_id, id);
alter table public.achats_regroupements_fiches drop constraint if exists achats_regroupements_ligne_fk;
alter table public.achats_regroupements_fiches add constraint achats_regroupements_ligne_fk foreign key (espace_id, ligne_id) references public.lignes_facture_lues (espace_id, id);
alter table public.achats_regroupements_fiches drop constraint if exists achats_regroupements_lien_ancien_fk;
alter table public.achats_regroupements_fiches add constraint achats_regroupements_lien_ancien_fk foreign key (espace_id, lien_ancien_id) references public.lignes_facture_articles (espace_id, id);
alter table public.achats_regroupements_fiches drop constraint if exists achats_regroupements_lien_nouveau_fk;
alter table public.achats_regroupements_fiches add constraint achats_regroupements_lien_nouveau_fk foreign key (espace_id, lien_nouveau_id) references public.lignes_facture_articles (espace_id, id);
alter table public.achats_regroupements_fiches drop constraint if exists achats_regroupements_bon_fk;
alter table public.achats_regroupements_fiches add constraint achats_regroupements_bon_fk foreign key (espace_id, bon_id) references public.achats_bons_cites (espace_id, id);
select public.poser_contrainte_liste('achats_regroupements_fiches', 'achats_regroupements_genre_liste', 'genre = any (array[''ligne'', ''reference'', ''bon''])');
create index if not exists achats_regroupements_groupe_idx on public.achats_regroupements_fiches (espace_id, groupe);
create index if not exists achats_regroupements_origine_idx on public.achats_regroupements_fiches (espace_id, fiche_origine_id);
create index if not exists achats_regroupements_fiche_idx on public.achats_regroupements_fiches (espace_id, fiche_id);
comment on table public.achats_regroupements_fiches is 'Ce qu''un regroupement de fiches article a changé, pour pouvoir le défaire : une ligne par ligne déplacée, référence retirée ou référence écartée. Ajout seul.';
comment on column public.achats_regroupements_fiches.rang is 'L''ordre d''écriture.';
comment on column public.achats_regroupements_fiches.groupe is 'Le regroupement : un identifiant par groupe de fiches traité.';
comment on column public.achats_regroupements_fiches.genre is 'ligne (déplacée), reference (retirée de la fiche gardée) ou bon (référence écartée pour un groupe « à regarder »).';
comment on column public.achats_regroupements_fiches.fiche_gardee_id is 'La fiche gardée du groupe.';
comment on column public.achats_regroupements_fiches.ligne_id is 'La ligne de facture déplacée (genre ligne).';
comment on column public.achats_regroupements_fiches.fiche_origine_id is 'La fiche d''où vient la ligne.';
comment on column public.achats_regroupements_fiches.fiche_id is 'La fiche où la ligne est allée.';
comment on column public.achats_regroupements_fiches.lien_ancien_id is 'Le lien ligne-article d''avant.';
comment on column public.achats_regroupements_fiches.lien_nouveau_id is 'Le lien posé par le regroupement : la ligne n''est rendue que si c''est toujours lui.';
comment on column public.achats_regroupements_fiches.reference_retiree is 'La référence retirée de la fiche gardée, telle qu''elle était écrite (genre reference).';
comment on column public.achats_regroupements_fiches.bon_id is 'La ligne d''achats_bons_cites écrite pour ce groupe (genre bon).';
comment on column public.achats_regroupements_fiches.defait_le is 'Quand ce changement a été défait ; vide sinon.';

create or replace function public.achats_regroupements_fige() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if old.defait_le is not null or (to_jsonb(new) - array['defait_le', 'modifie_le', 'modifie_par', 'par_ou']) is distinct from (to_jsonb(old) - array['defait_le', 'modifie_le', 'modifie_par', 'par_ou']) then
    raise exception 'Le journal des regroupements ne se modifie pas : on marque seulement « défait », une fois' using errcode = 'P0001', detail = 'ajout_seul';
  end if;
  return new;
end $$;
drop trigger if exists ba_achats_regroupements_fige on public.achats_regroupements_fiches;
create trigger ba_achats_regroupements_fige before update on public.achats_regroupements_fiches for each row execute function public.achats_regroupements_fige();

-- ------------------------------------------------------------------ 2. Pourquoi une référence ne compte pas, et les groupes (lecture seule)
-- « vide », « bon » ou « plaque » : elle ne compte pas, à cause de 243 seulement. « compte » ou « 073 » (code écarté) : elle n'entre dans aucune preuve.
create or replace function public.cause_reference(p_four uuid, p_ref text) returns text
language sql stable
set search_path = public, pg_temp as $$
  select case
    when r is null then 'vide'
    when exists (select 1 from public.articles_fournisseur a where a.fournisseur_id = p_four and a.code_fourre_tout = r) then '073'
    when exists (select 1 from public.articles_fournisseur a where a.fournisseur_id = p_four and a.reference_normalisee = r and (a.vraie_reference or a.laisse_tel_quel)) then 'compte'
    when exists (select 1 from public.achats_bons_cites b where b.cle = r and b.defait_le is null
                  and case when b.origine = 'analyse' then public.fournisseur_facture_ia(b.facture_id) = p_four else b.fournisseur_id = p_four end) then 'bon'
    when r ~ '^[A-Z]{2}[0-9]{3}[A-Z]{2}$' and exists (select 1 from public.fournisseurs f where f.id = p_four and f.imprime_des_plaques) then 'plaque'
    else 'compte' end
  from (select public.normaliser_reference(p_ref) as r offset 0) x   -- « offset 0 » : voir 243
$$;

-- Une ligne qu'un regroupement a le droit de déplacer.
create or replace function public.ligne_deplacable(p_ligne uuid, p_facture uuid) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select public.statut_de_facture(p_facture) in ('a_valider', 'acceptee')
     and not exists (select 1 from public.contestations c where c.ligne_id = p_ligne)
     and not exists (select 1 from public.decisions_hausses d where d.ligne_origine_id = p_ligne)
     and not exists (select 1 from public.lignes_facture_corrigees k where k.ligne_id = p_ligne and k.archive_le is null)
$$;

-- Les groupes de l'espace posé (ou d'un seul triplet). role : gardee, membre ou laissee (avec la raison). Une clé peut avoir les deux sortes.
create or replace function public.regroupement_groupes(p_four uuid default null, p_designation text default null, p_unite text default null)
returns table(fournisseur_id uuid, designation_normalisee text, unite_normalisee text, sorte text, fiche_id uuid, role text, raison text)
language plpgsql stable
set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_espace text := public.espace_obligatoire();
  k record; f record; v_sorte text; v_jumelle public.articles_fournisseur%rowtype; v_gardee public.articles_fournisseur%rowtype;
  v_membres uuid[]; v_prouves uuid[]; v_ecartees uuid[]; v_raisons text[]; v_choisis uuid[]; v_a public.articles_fournisseur%rowtype; v_id uuid; v_r text; v_i integer;
  v_interne_g uuid; v_raison_jumelle text;
begin
  for k in
    select a.fournisseur_id as four, a.designation_normalisee as des, a.unite_normalisee as uni
      from public.articles_fournisseur a
     where a.espace_id = v_espace and a.designation_normalisee is not null
       and (p_four is null or (a.fournisseur_id = p_four and a.designation_normalisee = p_designation and a.unite_normalisee is not distinct from p_unite))
     group by 1, 2, 3
    having count(*) filter (where a.reference_normalisee is not null) > 0
     order by 1, 2, 3
  loop
    select * into v_jumelle from public.articles_fournisseur a
     where a.espace_id = v_espace and a.fournisseur_id = k.four and a.reference_normalisee is null and a.designation_normalisee = k.des and a.unite_normalisee is not distinct from k.uni;
    v_raison_jumelle := case when v_jumelle.id is null then null
      when v_jumelle.code_fourre_tout is not null or coalesce(v_jumelle.vraie_reference, false) or coalesce(v_jumelle.laisse_tel_quel, false) then 'fiche_sans_reference_protegee'
      when public.article_avec_decisions(v_jumelle.id) then 'fiche_sans_reference_decidee' end;
    v_membres := '{}'; v_prouves := '{}'; v_ecartees := '{}'; v_raisons := '{}';
    for f in
      select a.* from public.articles_fournisseur a
       where a.espace_id = v_espace and a.fournisseur_id = k.four and a.designation_normalisee = k.des and a.unite_normalisee is not distinct from k.uni
         and a.reference_normalisee is not null
         and exists (select 1 from public.lignes_facture l where l.article_fournisseur_id = a.id and public.ligne_deplacable(l.id, l.facture_id))
       order by a.cree_le, a.id
    loop
      v_r := case when f.code_fourre_tout is not null or coalesce(f.vraie_reference, false) or coalesce(f.laisse_tel_quel, false) then 'fiche_protegee'
                  when public.article_avec_decisions(f.id) then 'decision'
                  else v_raison_jumelle end;
      if v_r is not null then v_ecartees := v_ecartees || f.id; v_raisons := v_raisons || v_r; continue; end if;
      v_membres := v_membres || f.id;
      if public.cause_reference(k.four, f.reference) in ('bon', 'plaque')
         and not exists (select 1 from public.lignes_facture l where l.article_fournisseur_id = f.id and public.cause_reference(k.four, l.reference_fournisseur) not in ('vide', 'bon', 'plaque')) then
        v_prouves := v_prouves || f.id;
      end if;
    end loop;

    foreach v_sorte in array array['prouve', 'a_regarder'] loop
      v_choisis := case when v_sorte = 'prouve' then v_prouves else v_membres end;
      if v_sorte = 'prouve' and cardinality(v_prouves) = 0 then continue; end if;
      if v_sorte = 'a_regarder' and (cardinality(v_membres) = cardinality(v_prouves)
          or cardinality(v_membres) + (v_jumelle.id is not null)::int < 2) then continue; end if;
      if v_jumelle.id is not null then v_gardee := v_jumelle;
      else select * into v_gardee from public.articles_fournisseur a where a.id = v_choisis[1];
      end if;
      select r.article_reference_id into v_interne_g from public.rapprochements_articles r where r.article_fournisseur_id = v_gardee.id;
      fournisseur_id := k.four; designation_normalisee := k.des; unite_normalisee := k.uni; sorte := v_sorte;
      fiche_id := v_gardee.id; role := 'gardee'; raison := null; return next;
      foreach v_id in array v_choisis loop
        continue when v_id = v_gardee.id;
        select * into v_a from public.articles_fournisseur a where a.id = v_id;
        fiche_id := v_id;
        raison := case
          when exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = v_id and r.article_reference_id is distinct from v_interne_g) then 'autre_article_interne'
          when exists (select 1 from public.suggestions_refusees s where s.article_fournisseur_id = v_id) then 'suggestion_refusee'
          when (v_a.nature_choisie is not null or v_gardee.nature_choisie is not null)
               and coalesce(v_a.nature_choisie, v_a.nature_proposee, 'article') <> coalesce(v_gardee.nature_choisie, v_gardee.nature_proposee, 'article') then 'nature_differente' end;
        role := case when raison is null then 'membre' else 'laissee' end;
        return next;
      end loop;
    end loop;

    -- Les fiches écartées d'office, une fois par clé.
    for v_i in 1 .. cardinality(v_ecartees) loop
      -- Un article ordinaire, seul avec une vraie référence, n'est pas « laissé de côté » : il n'est candidat à rien.
      continue when cardinality(v_membres) = 0 and cardinality(v_ecartees) < 2 and v_jumelle.id is null
        and not exists (select 1 from public.articles_fournisseur a where a.id = v_ecartees[v_i] and public.cause_reference(k.four, a.reference) in ('bon', 'plaque'));
      fournisseur_id := k.four; designation_normalisee := k.des; unite_normalisee := k.uni; sorte := 'prouve';
      fiche_id := v_ecartees[v_i]; role := 'laissee'; raison := v_raisons[v_i]; return next;
    end loop;
  end loop;
end $$;

-- ------------------------------------------------------------------ 3. Regrouper UN groupe (réservé au compte propriétaire)
create or replace function public.regrouper_un_groupe(p_four uuid, p_designation text, p_unite text, p_sorte text, p_qui text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_groupe uuid := gen_random_uuid(); v_gardee public.articles_fournisseur%rowtype; v_fiches uuid[]; v_avec uuid[]; l record; v_cible uuid; v_lien_avant uuid; v_lien_apres uuid; v_bon uuid; r record;
  v_qui_avant text := coalesce(current_setting('app.utilisateur', true), '');
  v_n integer := 0; v_refs integer := 0; v_bons integer := 0; v_touchees uuid[] := '{}';
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then raise exception 'Regroupement : l''identité (qui) est obligatoire'; end if;
  perform pg_advisory_xact_lock(hashtextextended('articles:' || p_four::text, 0));
  select a.* into v_gardee from public.regroupement_groupes(p_four, p_designation, p_unite) g join public.articles_fournisseur a on a.id = g.fiche_id
   where g.sorte = p_sorte and g.role = 'gardee';
  if not found then return jsonb_build_object('groupe', null, 'lignes_deplacees', 0, 'references_retirees', 0, 'references_ecartees', 0); end if;
  select coalesce(array_agg(g.fiche_id), '{}') into v_fiches from public.regroupement_groupes(p_four, p_designation, p_unite) g
   where g.sorte = p_sorte and g.role = 'membre';
  -- La fiche gardée est traitée comme les autres quand elle avait une référence (elle est la plus ancienne du groupe).
  v_avec := case when v_gardee.reference_normalisee is null then v_fiches else v_gardee.id || v_fiches end;
  perform set_config('app.utilisateur', 'migration', true);

  if p_sorte = 'a_regarder' then
    for r in select distinct a.reference, a.reference_normalisee as cle from public.articles_fournisseur a where a.id = any (v_avec) order by 2 loop
      if exists (select 1 from public.articles_fournisseur a where a.fournisseur_id = p_four and a.reference_normalisee = r.cle and (a.vraie_reference or a.laisse_tel_quel)) then
        raise exception 'Regroupement : la référence % est déclarée vraie pour ce fournisseur', r.cle using errcode = 'P0001', detail = 'reference_protegee';
      end if;
      continue when public.cause_reference(p_four, r.reference) <> 'compte';
      insert into public.achats_bons_cites (origine, fournisseur_id, numero, cle) values ('proprietaire', p_four, left(r.reference, 200), r.cle)
      on conflict do nothing returning id into v_bon;
      if v_bon is not null then
        insert into public.achats_regroupements_fiches (groupe, genre, fiche_gardee_id, bon_id) values (v_groupe, 'bon', v_gardee.id, v_bon);
        v_bons := v_bons + 1;
      end if;
    end loop;
  end if;

  if v_gardee.reference_normalisee is not null then
    update public.articles_fournisseur set reference = null where id = v_gardee.id;
    insert into public.achats_regroupements_fiches (groupe, genre, fiche_gardee_id, reference_retiree) values (v_groupe, 'reference', v_gardee.id, v_gardee.reference);
    v_refs := 1;
  end if;

  for l in
    select x.id, x.facture_id, x.article_fournisseur_id as de, x.reference_fournisseur, x.designation, x.unite, x.designation_normalisee, x.unite_normalisee
      from public.lignes_facture x
     where x.article_fournisseur_id = any (v_avec) and public.ligne_deplacable(x.id, x.facture_id)
     order by x.facture_id, x."position"
  loop
    if l.designation_normalisee is not distinct from p_designation and l.unite_normalisee is not distinct from p_unite then
      v_cible := v_gardee.id;
    elsif public.cause_reference(p_four, l.reference_fournisseur) in ('vide', 'bon', 'plaque') and l.designation_normalisee is not null then
      v_cible := public.article_pour_ligne(p_four, l.reference_fournisseur, l.designation, l.unite, l.designation_normalisee, l.unite_normalisee, p_qui, null);
    else
      continue;   -- sa référence compte : la ligne reste où elle est
    end if;
    continue when v_cible is null or v_cible = l.de;
    continue when v_cible <> v_gardee.id and public.article_avec_decisions(v_cible);
    -- Jamais une ligne sur une fiche dont la désignation ou l'unité n'est pas la sienne.
    continue when not exists (select 1 from public.articles_fournisseur a where a.id = v_cible
                    and a.designation_normalisee is not distinct from l.designation_normalisee and a.unite_normalisee is not distinct from l.unite_normalisee);
    select y.id into v_lien_avant from public.lignes_facture_articles y where y.ligne_id = l.id and y.archive_le is null;
    -- Exception de 004 : le rattachement fait par la base sur une facture acceptée.
    perform set_config('app.rattachement_interne', l.facture_id::text, true);
    perform public.lier_ligne_article(l.id, v_cible);
    perform set_config('app.rattachement_interne', '', true);
    select y.id into v_lien_apres from public.lignes_facture_articles y where y.ligne_id = l.id and y.archive_le is null;
    insert into public.achats_regroupements_fiches (groupe, genre, fiche_gardee_id, ligne_id, fiche_origine_id, fiche_id, lien_ancien_id, lien_nouveau_id)
    values (v_groupe, 'ligne', v_gardee.id, l.id, l.de, v_cible, v_lien_avant, v_lien_apres);
    v_n := v_n + 1;
    v_touchees := v_touchees || l.de || v_cible;
  end loop;

  if v_n + v_refs + v_bons > 0 then
    v_touchees := v_touchees || v_gardee.id;
    for r in select distinct u.a from unnest(v_touchees) u(a) order by 1 loop
      perform public.journaliser_modification('articles_fournisseur', r.a, 'modification', p_qui, null,
        case when r.a = v_gardee.id then jsonb_build_object('reference', v_gardee.reference) end,
        jsonb_build_object('motif', 'regroupement des fiches', 'groupe', v_groupe, 'sorte', p_sorte, 'fiche_gardee', v_gardee.id,
          'reference_retiree', r.a = v_gardee.id and v_refs = 1,
          'lignes_parties', (select count(*) from public.achats_regroupements_fiches j where j.groupe = v_groupe and j.fiche_origine_id = r.a),
          'lignes_arrivees', (select count(*) from public.achats_regroupements_fiches j where j.groupe = v_groupe and j.fiche_id = r.a)));
      -- Les carnets du coût des hausses (137), par la fonction en vigueur le jour du geste.
      if to_regprocedure('public.refaire_carnets_article(uuid)') is not null then perform public.refaire_carnets_article(r.a); end if;
    end loop;
  end if;
  perform set_config('app.utilisateur', v_qui_avant, true);
  return jsonb_build_object('groupe', case when v_n + v_refs + v_bons > 0 then v_groupe end, 'lignes_deplacees', v_n, 'references_retirees', v_refs, 'references_ecartees', v_bons);
end $$;

-- « Ce groupe-là » : « à regarder » s'il en est un, sinon le groupe prouvé.
create or replace function public.regrouper_groupe_fiches(p_four uuid, p_designation text, p_unite text, p_qui text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_sorte text;
begin
  perform public.espace_obligatoire();
  select g.sorte into v_sorte from public.regroupement_groupes(p_four, p_designation, p_unite) g where g.role = 'gardee' order by (g.sorte = 'a_regarder') desc limit 1;
  return public.regrouper_un_groupe(p_four, p_designation, p_unite, coalesce(v_sorte, 'prouve'), p_qui);
end $$;

-- « Tous les groupes prouvés de l'espace ».
create or replace function public.regrouper_fiches_prouvees(p_qui text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare g record; v jsonb; v_g integer := 0; v_n integer := 0; v_r integer := 0;
begin
  perform public.espace_obligatoire();
  for g in select x.fournisseur_id, x.designation_normalisee, x.unite_normalisee from public.regroupement_groupes() x
            where x.sorte = 'prouve' and x.role = 'gardee' order by 1, 2, 3 loop
    v := public.regrouper_un_groupe(g.fournisseur_id, g.designation_normalisee, g.unite_normalisee, 'prouve', p_qui);
    if v ->> 'groupe' is not null then
      v_g := v_g + 1; v_n := v_n + (v ->> 'lignes_deplacees')::int; v_r := v_r + (v ->> 'references_retirees')::int;
    end if;
  end loop;
  return jsonb_build_object('groupes', v_g, 'lignes_deplacees', v_n, 'references_retirees', v_r);
end $$;

-- ------------------------------------------------------------------ 4. Défaire (rien n'est forcé)
create or replace function public.defaire_regroupement_fiches(p_groupe uuid, p_qui text, p_malgre_decisions boolean default false) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_espace text := public.espace_obligatoire(); g record; l record; v_four uuid; v_ref_cle text; v_raison text; v_touchees uuid[];
  v_qui_avant text := coalesce(current_setting('app.utilisateur', true), '');
  v_lignes integer := 0; v_refs integer := 0; v_bons integer := 0; v_laisses jsonb := '[]'::jsonb; v_arretes jsonb := '[]'::jsonb;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then raise exception 'Regroupement : l''identité (qui) est obligatoire'; end if;
  for g in
    select j.groupe, j.fiche_gardee_id from public.achats_regroupements_fiches j
     where j.espace_id = v_espace and j.defait_le is null and (p_groupe is null or j.groupe = p_groupe)
     group by j.groupe, j.fiche_gardee_id order by max(j.rang) desc
  loop
    select a.fournisseur_id into v_four from public.articles_fournisseur a where a.id = g.fiche_gardee_id;
    perform pg_advisory_xact_lock(hashtextextended('articles:' || v_four::text, 0));
    -- Aucune fiche d'arrivée ne portait de décision au moment du regroupement : en porter une aujourd'hui, c'est qu'elle a été prise depuis.
    if not coalesce(p_malgre_decisions, false) and exists (select 1 from (select g.fiche_gardee_id as a union
          select j.fiche_id from public.achats_regroupements_fiches j where j.groupe = g.groupe and j.genre = 'ligne') x where public.article_avec_decisions(x.a)) then
      v_arretes := v_arretes || jsonb_build_object('groupe', g.groupe, 'raison', 'decision_depuis');
      continue;
    end if;
    perform set_config('app.utilisateur', 'migration', true);
    v_touchees := array[g.fiche_gardee_id];
    update public.achats_bons_cites b set defait_le = now()
     where b.defait_le is null and b.id in (select j.bon_id from public.achats_regroupements_fiches j where j.groupe = g.groupe and j.genre = 'bon' and j.defait_le is null);
    update public.achats_regroupements_fiches set defait_le = now() where groupe = g.groupe and genre = 'bon' and defait_le is null;
    if found then v_bons := v_bons + 1; end if;

    for l in
      select j.id, j.ligne_id, j.fiche_origine_id, j.fiche_id, j.lien_nouveau_id, x.facture_id, x.archive_le as ligne_archivee,
             (select y.id from public.lignes_facture_articles y where y.ligne_id = j.ligne_id and y.archive_le is null) as lien_actuel
        from public.achats_regroupements_fiches j join public.lignes_facture_lues x on x.id = j.ligne_id
       where j.groupe = g.groupe and j.genre = 'ligne' and j.defait_le is null order by j.rang desc
    loop
      v_raison := case
        when l.ligne_archivee is not null then 'ligne_relue'
        when l.lien_actuel is distinct from l.lien_nouveau_id then 'lien_change'
        when exists (select 1 from public.contestations c where c.ligne_id = l.ligne_id) then 'contestee'
        when exists (select 1 from public.decisions_hausses d where d.ligne_origine_id = l.ligne_id) then 'decision'
        when exists (select 1 from public.lignes_facture_corrigees k where k.ligne_id = l.ligne_id and k.archive_le is null) then 'corrigee' end;
      if v_raison is not null then
        v_laisses := v_laisses || jsonb_build_object('groupe', g.groupe, 'ligne', l.ligne_id, 'raison', v_raison);
        continue;
      end if;
      perform set_config('app.rattachement_interne', l.facture_id::text, true);
      perform public.lier_ligne_article(l.ligne_id, l.fiche_origine_id);
      perform set_config('app.rattachement_interne', '', true);
      update public.achats_regroupements_fiches set defait_le = now() where id = l.id;
      v_lignes := v_lignes + 1;
      v_touchees := v_touchees || l.fiche_origine_id || l.fiche_id;
    end loop;

    for l in select j.id, j.reference_retiree from public.achats_regroupements_fiches j where j.groupe = g.groupe and j.genre = 'reference' and j.defait_le is null loop
      v_ref_cle := public.normaliser_reference(l.reference_retiree);
      if exists (select 1 from public.articles_fournisseur a where a.fournisseur_id = v_four and a.reference_normalisee = v_ref_cle)
         or exists (select 1 from public.articles_fournisseur a where a.id = g.fiche_gardee_id and a.reference_normalisee is not null) then
        v_laisses := v_laisses || jsonb_build_object('groupe', g.groupe, 'fiche', g.fiche_gardee_id, 'raison', 'reference_prise');
        continue;
      end if;
      update public.articles_fournisseur set reference = l.reference_retiree where id = g.fiche_gardee_id;
      update public.achats_regroupements_fiches set defait_le = now() where id = l.id;
      v_refs := v_refs + 1;
    end loop;

    for l in select distinct u.a from unnest(v_touchees) u(a) order by 1 loop
      perform public.journaliser_modification('articles_fournisseur', l.a, 'modification', p_qui, null, null,
        jsonb_build_object('motif', 'regroupement defait', 'groupe', g.groupe));
      if to_regprocedure('public.refaire_carnets_article(uuid)') is not null then perform public.refaire_carnets_article(l.a); end if;
    end loop;
    perform set_config('app.utilisateur', v_qui_avant, true);
  end loop;
  return jsonb_build_object('lignes_rendues', v_lignes, 'references_rendues', v_refs, 'groupes_bons_defaits', v_bons, 'laisses', v_laisses, 'arretes', v_arretes);
end $$;

-- ------------------------------------------------------------------ 5. Les fiches vidées ne sont plus listées (ni proposées à l'IA)
-- Le texte de 114, plus les fiches touchées par un regroupement qui n'ont plus aucune ligne en cours (vidées, ou créées puis vidées par un retour arrière).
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
                    where a.article_fournisseur_id = f.id and a.archive_le is null);
comment on view public.v_articles_rejetes_seulement is 'Les articles cachés de la liste : toutes leurs lignes sont sur des factures rejetées, ou un regroupement les a vidés. Rien n''est effacé.';

-- ------------------------------------------------------------------ 6. Les droits (à CHAQUE passage) : tout est au propriétaire ; la porte lit le journal (la vue le lit)
revoke all on public.achats_regroupements_fiches from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.achats_regroupements_fiches to porte;
revoke all on public.v_articles_rejetes_seulement from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_articles_rejetes_seulement to porte;
revoke all on function public.achats_regroupements_fige(), public.cause_reference(uuid, text), public.ligne_deplacable(uuid, uuid), public.regroupement_groupes(uuid, text, text),
  public.regrouper_un_groupe(uuid, text, text, text, text), public.regrouper_groupe_fiches(uuid, text, text, text), public.regrouper_fiches_prouvees(text),
  public.defaire_regroupement_fiches(uuid, text, boolean) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;

-- ------------------------------------------------------------------ 7. Registre et mode d'emploi
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('achats_regroupements_fiches', 'source', null, null, false, 'Ce qu''un regroupement de fiches article a changé (lignes déplacées, références retirées), pour pouvoir le défaire.',
   'Un journal : une ligne par changement ; une ligne défaite reste.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier, archive_le = null;
select public.poser_liste_tables_journal();
do $$ begin
  perform public.poser_listes_socle('achats_regroupements_fiches'); perform public.poser_par_ou('achats_regroupements_fiches'); perform public.poser_id_fige('achats_regroupements_fiches');
end $$;
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Ces lignes s''écrivent toutes seules quand le propriétaire regroupe des fiches article.'
 where objet = 'achats_regroupements_fiches' and espace_id = public.espace_courant();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select 'achats_regroupements_fiches', c, 'saisi', 'non', 'Écrit par le regroupement des fiches : il ne se modifie pas.', true
  from unnest(array['rang', 'groupe', 'genre', 'fiche_gardee_id', 'ligne_id', 'fiche_origine_id', 'fiche_id', 'lien_ancien_id', 'lien_nouveau_id', 'reference_retiree', 'bon_id', 'defait_le', 'archive_le']) c
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
