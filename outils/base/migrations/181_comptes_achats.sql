-- 181 : L'ÉTAPE « COMPTES » D'UNE FACTURE D'ACHAT, ET LE CARNET QUI PROPOSE LES COMPTES (maquette « Comptes » et réponses du propriétaire du 23/12/2026).
-- PAS ENCORE INSTALLÉE. À installer APRÈS 036, 100, 141, 145, 177 et 178 (garde en tête) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), comptages avant et après (factures_identite, lignes_facture_lues, affectations_achats inchangées). Le code marche sans elle. Rejouable.
-- Modifie des données existantes : NON (quatre tables neuves). Aucune fonction « security definer ». AUCUN APPEL À UNE IA : le carnet est appris des choix des personnes.
--
-- LES MOTS
--   - Un COMPTE : un numéro et un nom, donnés par le comptable de l'espace (comptes_comptables). Aucun compte dans ce fichier : chaque espace charge les siens (charger_comptes).
--   - LE CARNET (carnet_comptes) : UN SEUL ÉTAGE (décision du 23/12/2026) : « chez ce fournisseur, cet article → ce compte ». L'article : son code ; sans code, sa désignation. Pas de page
--     commune à plusieurs fournisseurs, pas de clé par catégorie.
--
-- QUEL COMPTE EST MONTRÉ (comptes_de_facture, écrit UNE fois pour l'écran, le tableau à télécharger et l'automatique)
--   1. Le choix d'une personne passe toujours. Un compte pour toute la facture ; une ligne a le sien seulement s'il diffère. Changer le compte de la facture ne change JAMAIS une ligne qui a
--      son propre compte.
--   2. Sinon, sur une ligne : ce que dit le CARNET pour cet article, même si la facture a un autre compte ; sinon, la toute première fois, le compte HABITUEL de sa catégorie si un seul
--      compte utile va avec ; sinon la SUGGESTION (compte_suggere : vide aujourd'hui, c'est le point de branchement d'une IA à venir, dans une autre PR). L'ordre est écrit à UN SEUL endroit :
--      ordre_sources_comptes().
--   3. Sur toute la facture : le compte du carnet si TOUTES ses lignes y sont et y ont le même ; sinon l'habituel de sa catégorie ; sinon à choisir. Quand chaque ligne a déjà son compte, celui
--      de la facture ne sert plus à rien (« par_ligne »), sauf s'il reste un montant qui n'est sur aucune ligne.
--   4. Une ligne sans réponse suit la facture, sauf si sa catégorie est différente : elle reçoit sa propre proposition, ou reste « à choisir ».
--
-- CE QUI S'APPREND quand une personne choisit : sur une ligne, l'article de cette ligne ; sur toute la facture, les articles des lignes qui la suivent et qui ne sont pas encore au carnet. Le
--   DERNIER choix d'une personne sur un article remplace le lien (l'ancien est archivé, le nouveau repart à « je valide moi-même »). Valider une proposition ne change rien, elle compte. Un lien
--   « sans IA » ne bouge pas.
--
-- L'ÉTOILE (une par lien, partagée par tout l'espace) : manuel (départ), sans_ia, auto. AUTOMATIQUE : valider_comptes_auto(), appelée par la routine de lecture sous la voie « robot:regles »,
--   pose le compte du carnet sur les factures ARRIVÉES APRÈS ce réglage, seulement là où personne n'a jamais répondu. Une personne a répondu pour « Toute la facture » (un compte, ou vidé) :
--   le robot ne touche plus à cette facture, lignes comprises (le compte d'une ligne prime : il annulerait ce choix). Elle n'apprend rien et ne compte rien.
--
-- LA RELECTURE NE FAIT RIEN PERDRE : facture_a_lignes_affectees (100, la relecture ordinaire) et ligne_lue_touchee (141, la relecture par le code) regardent aussi le compte qu'une personne a
--   choisi, ou vidé, sur une ligne. APRÈS UN REJEU DE 100 OU DE 141 : REJOUER 181 DANS LA MÊME TRANSACTION.
-- Retour arrière : scripts/181-revenir.sql (aucune ligne effacée), AVANT ceux de 178 et 177.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.affectations_achats') is null or to_regprocedure('public.assignations_ouvertes(uuid)') is null or to_regprocedure('public.geste_d_une_personne()') is null
     or to_regprocedure('public.fournisseur_lu_facture(uuid)') is null or to_regprocedure('public.validations_de_suite(uuid)') is null or to_regclass('public.v_factures_test') is null
     or to_regprocedure('public.ligne_lue_touchee(uuid)') is null then
    raise exception '181 demande les migrations 036, 100, 141, 145, 177 et 178';
  end if;
end $$;
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les comptes de l'espace
create table if not exists public.comptes_comptables (
  id uuid primary key default gen_random_uuid(),
  numero text not null,
  libelle text not null,
  utile boolean not null default false,
  categories text[] not null default '{}'
);
select public.poser_socle('comptes_comptables');
select public.poser_contrainte_liste('comptes_comptables', 'comptes_comptables_numero_format', 'numero ~ ''^[0-9A-Z]{3,15}$''');
select public.poser_contrainte_liste('comptes_comptables', 'comptes_comptables_libelle_format', 'char_length(btrim(libelle)) between 1 and 120');
select public.poser_contrainte_liste('comptes_comptables', 'comptes_comptables_categories_liste', 'categories <@ public.liste_categories_affectation()');
create unique index if not exists comptes_comptables_numero_unique on public.comptes_comptables (espace_id, numero);
comment on table public.comptes_comptables is 'Les comptes de la comptabilité de l''espace (numéro et nom), tels que son comptable les donne. Chargés par charger_comptes ; jamais modifiés depuis une facture.';
comment on column public.comptes_comptables.utile is 'Vrai : le compte est dans la liste courte de l''étape « Comptes ». Faux : il est sous « Voir tous les comptes ».';
comment on column public.comptes_comptables.categories is 'Les catégories d''achat dont ce compte est l''habitude. Une catégorie qui n''a qu''un seul compte utile préremplit ce compte la première fois.';

-- Charge ou met à jour la liste : [{ "numero", "libelle", "utile", "categories" }]. Un compte absent de la liste reste ; "archive": true le retire des listes (les choix déjà faits restent).
-- Compte propriétaire seulement (aucun droit donné à la porte), dans l'espace de la session. Rend le nombre de comptes écrits.
create or replace function public.charger_comptes(p_comptes jsonb) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_n integer;
begin
  perform public.espace_obligatoire();
  if p_comptes is null or jsonb_typeof(p_comptes) <> 'array' then raise exception 'Comptes : une liste JSON est attendue'; end if;
  insert into public.comptes_comptables (numero, libelle, utile, categories)
  select btrim(e.v ->> 'numero'), btrim(e.v ->> 'libelle'), coalesce((e.v ->> 'utile')::boolean, false),
         coalesce((select array_agg(c.x order by c.x) from jsonb_array_elements_text(case when jsonb_typeof(e.v -> 'categories') = 'array' then e.v -> 'categories' else '[]'::jsonb end) c(x)), '{}')
    from jsonb_array_elements(p_comptes) e(v)
  on conflict (espace_id, numero) do update set libelle = excluded.libelle, utile = excluded.utile, categories = excluded.categories;
  get diagnostics v_n = row_count;
  update public.comptes_comptables c set archive_le = case when x.archive then now() end, archive_par = case when x.archive then public.utilisateur_courant() end
    from (select btrim(e.v ->> 'numero') as numero, coalesce((e.v ->> 'archive')::boolean, false) as archive from jsonb_array_elements(p_comptes) e(v)) x
   where c.espace_id = public.espace_courant() and c.numero = x.numero and (c.archive_le is not null) <> x.archive;
  return v_n;
end $$;

-- LA CLÉ D'UN ARTICLE dans le carnet, à cet endroit seulement : son code, sinon sa désignation (mêmes majuscules, accents et ponctuation ignorés). Rien d'écrit : pas de clé, rien n'est retenu.
create or replace function public.cle_article_compte(p_code text, p_designation text) returns text
language sql immutable parallel safe
set search_path = public, pg_temp as $$
  select left(coalesce('c:' || public.norme_nom_chantier(p_code), 'd:' || public.norme_nom_chantier(p_designation)), 300)
$$;

-- Le compte habituel d'une catégorie : un seul compte utile et en service la porte ; sinon rien.
create or replace function public.compte_habituel(p_categorie text) returns uuid
language sql
set search_path = public, pg_temp as $$
  select case when count(*) = 1 then min(c.id::text)::uuid end from public.comptes_comptables c where c.utile and c.archive_le is null and p_categorie = any (c.categories)
$$;

-- LE POINT DE BRANCHEMENT de la première proposition par une IA (autre PR) : elle rangera sa suggestion en base AVANT, et cette fonction la LIRA pour un article absent du carnet. Aujourd'hui :
-- rien. Elle ne doit jamais appeler un service, ni rien écrire.
create or replace function public.compte_suggere(p_fournisseur_id uuid, p_cle text) returns uuid
language sql
set search_path = public, pg_temp as $$ select null::uuid $$;

-- L'ORDRE des propositions, à cet endroit seulement. Une source retirée de la liste n'est plus regardée.
create or replace function public.ordre_sources_comptes() returns text[]
language sql immutable parallel safe as $$ select array['carnet', 'habituel', 'suggestion']::text[] $$;

-- ------------------------------------------------------------------ 2. Le carnet
create table if not exists public.carnet_comptes (
  id uuid primary key default gen_random_uuid(),
  fournisseur_id uuid not null,
  cle text not null,                                -- cle_article_compte : « c: » et le code, ou « d: » et la désignation
  code text,                                        -- le code tel qu'il est écrit sur la facture du premier choix
  designation text not null,                        -- la désignation, pareil
  compte_id uuid not null,
  mode_ia text not null default 'manuel',
  suite_depuis bigint not null default 0,
  auto_depuis timestamptz
);
select public.poser_socle('carnet_comptes');
alter table public.carnet_comptes drop constraint if exists carnet_comptes_fournisseur_fk;
alter table public.carnet_comptes add constraint carnet_comptes_fournisseur_fk foreign key (espace_id, fournisseur_id) references public.fournisseurs (espace_id, id);
alter table public.carnet_comptes drop constraint if exists carnet_comptes_compte_fk;
alter table public.carnet_comptes add constraint carnet_comptes_compte_fk foreign key (espace_id, compte_id) references public.comptes_comptables (espace_id, id);
select public.poser_contrainte_liste('carnet_comptes', 'carnet_comptes_mode_liste', 'mode_ia = any (array[''auto'', ''manuel'', ''sans_ia''])');
select public.poser_contrainte_liste('carnet_comptes', 'carnet_comptes_cle_format', 'cle ~ ''^[cd]:.'' and char_length(cle) <= 300');
create unique index if not exists carnet_comptes_en_vigueur on public.carnet_comptes (espace_id, fournisseur_id, cle) where archive_le is null;
comment on table public.carnet_comptes is 'Le carnet des comptes, à un seul étage : chez un fournisseur, un article (son code, sinon sa désignation) désigne un compte. Appris des choix des personnes ; le dernier choix remplace le lien.';
comment on column public.carnet_comptes.mode_ia is 'L''étoile du lien, partagée par tout l''espace : manuel (une personne valide, le départ), auto (posé sans clic sur les factures arrivées ensuite), sans_ia (rien n''est proposé).';
comment on column public.carnet_comptes.suite_depuis is 'Les validations d''avant ce numéro d''ordre ne comptent plus dans la suite : une personne a dit « je valide moi-même ».';
comment on column public.carnet_comptes.auto_depuis is 'Quand l''étoile a été mise en automatique ; vide sinon.';

create table if not exists public.carnet_comptes_verdicts (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  lien_id uuid not null,
  facture_id uuid not null,
  ligne_id uuid not null,
  verdict text not null                             -- appris | valide | autre | aucun (mêmes mots que choix_ia_verdicts, 177)
);
select public.poser_socle('carnet_comptes_verdicts');
alter table public.carnet_comptes_verdicts drop constraint if exists carnet_comptes_verdicts_lien_fk;
alter table public.carnet_comptes_verdicts add constraint carnet_comptes_verdicts_lien_fk foreign key (espace_id, lien_id) references public.carnet_comptes (espace_id, id);
alter table public.carnet_comptes_verdicts drop constraint if exists carnet_comptes_verdicts_facture_fk;
alter table public.carnet_comptes_verdicts add constraint carnet_comptes_verdicts_facture_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
alter table public.carnet_comptes_verdicts drop constraint if exists carnet_comptes_verdicts_ligne_fk;
alter table public.carnet_comptes_verdicts add constraint carnet_comptes_verdicts_ligne_fk foreign key (espace_id, ligne_id) references public.lignes_facture_lues (espace_id, id);
select public.poser_contrainte_liste('carnet_comptes_verdicts', 'carnet_comptes_verdicts_verdict_liste', 'verdict = any (array[''appris'', ''valide'', ''autre'', ''aucun''])');
create index if not exists carnet_comptes_verdicts_lien_idx on public.carnet_comptes_verdicts (espace_id, lien_id, facture_id, ligne_id, ordre desc);
create index if not exists carnet_comptes_verdicts_facture_idx on public.carnet_comptes_verdicts (espace_id, facture_id, ligne_id);
drop trigger if exists carnet_comptes_verdicts_ajout_seul on public.carnet_comptes_verdicts;
create trigger carnet_comptes_verdicts_ajout_seul before update on public.carnet_comptes_verdicts for each row execute function public.ajout_seul();
comment on table public.carnet_comptes_verdicts is 'Ce qu''une personne a fait de la proposition d''un lien du carnet, ligne par ligne. Ajout seul : la dernière ligne fait foi. Sert aux validations de suite.';

-- La suite : les FACTURES (pas les lignes) où ce lien a été validé depuis le dernier « autre choix ».
create or replace function public.validations_de_suite_compte(p_lien_id uuid) returns integer
language sql
set search_path = public, pg_temp as $$
  with d as (select distinct on (v.facture_id, v.ligne_id) v.facture_id, v.verdict, v.ordre from public.carnet_comptes_verdicts v where v.lien_id = p_lien_id order by v.facture_id, v.ligne_id, v.ordre desc)
  select count(distinct d.facture_id)::integer from d
   where d.verdict = 'valide' and d.ordre > greatest(coalesce((select n.suite_depuis from public.carnet_comptes n where n.id = p_lien_id), 0),
                                                      coalesce((select max(x.ordre) from d x where x.verdict = 'autre'), 0))
$$;

-- ------------------------------------------------------------------ 3. Le compte choisi, endroit par endroit (ajout seul : la dernière ligne d'un endroit fait foi)
create table if not exists public.comptes_factures (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  facture_id uuid not null,
  niveau text not null,                             -- facture | ligne
  ligne_id uuid,
  reponse text not null,                            -- compte | comme_au_dessus (ligne : comme toute la facture) | a_choisir (la case est vidée)
  compte_id uuid,
  origine text not null default 'personne'          -- personne | automatique
);
select public.poser_socle('comptes_factures');
alter table public.comptes_factures drop constraint if exists comptes_factures_facture_fk;
alter table public.comptes_factures add constraint comptes_factures_facture_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
alter table public.comptes_factures drop constraint if exists comptes_factures_ligne_fk;
alter table public.comptes_factures add constraint comptes_factures_ligne_fk foreign key (espace_id, ligne_id) references public.lignes_facture_lues (espace_id, id);
alter table public.comptes_factures drop constraint if exists comptes_factures_compte_fk;
alter table public.comptes_factures add constraint comptes_factures_compte_fk foreign key (espace_id, compte_id) references public.comptes_comptables (espace_id, id);
select public.poser_contrainte_liste('comptes_factures', 'comptes_factures_niveau_liste', 'niveau = any (array[''facture'', ''ligne''])');
select public.poser_contrainte_liste('comptes_factures', 'comptes_factures_reponse_liste', 'reponse = any (array[''compte'', ''comme_au_dessus'', ''a_choisir''])');
select public.poser_contrainte_liste('comptes_factures', 'comptes_factures_origine_liste', 'origine = any (array[''personne'', ''automatique''])');
alter table public.comptes_factures drop constraint if exists comptes_factures_forme;
alter table public.comptes_factures add constraint comptes_factures_forme check ((niveau = 'ligne') = (ligne_id is not null) and (reponse = 'compte') = (compte_id is not null)
  and not (niveau = 'facture' and reponse = 'comme_au_dessus'));
create index if not exists comptes_factures_endroit_idx on public.comptes_factures (espace_id, facture_id, niveau, ligne_id, ordre desc);
comment on table public.comptes_factures is 'Le compte choisi pour toute une facture, ou pour une ligne qui diffère. Ajout seul : la dernière ligne d''un endroit est sa réponse courante. Écrite seulement par affecter_compte et par l''automatique.';

-- Le cadenas des trois tables : par les fonctions de ce fichier seulement ; une personne, ou l'automatique sur comptes_factures.
create or replace function public.comptes_achats_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_par text := coalesce(current_setting('app.comptes_porte', true), '');
  v_libres text[] := array['mode_ia', 'suite_depuis', 'auto_depuis', 'archive_le', 'archive_par', 'modifie_le', 'modifie_par', 'par_ou'];
begin
  if v_par = 'personne' and public.geste_d_une_personne() and (tg_table_name <> 'comptes_factures' or to_jsonb(new) ->> 'origine' = 'personne') then null;
  elsif v_par = 'automatique' and tg_table_name = 'comptes_factures' and to_jsonb(new) ->> 'origine' = 'automatique' and to_jsonb(new) ->> 'reponse' = 'compte'
        and public.utilisateur_courant() = 'robot:regles' and coalesce(public.par_ou_courant(), '') = 'robot:regles' then null;
  else
    raise exception 'Un compte se choisit sur la fiche de la facture, par une personne' using errcode = 'P0001', detail = 'compte_par_la_fiche';
  end if;
  if tg_op = 'UPDATE' and (tg_table_name <> 'carnet_comptes' or old.archive_le is not null or (to_jsonb(new) - v_libres) is distinct from (to_jsonb(old) - v_libres)) then
    raise exception 'Un compte choisi et un lien retenu ne se modifient pas : on en ajoute un nouveau' using errcode = 'P0001', detail = 'cle_metier_figee';
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['comptes_factures', 'carnet_comptes', 'carnet_comptes_verdicts'] loop
    execute format('drop trigger if exists ba_%s_garde on public.%I', t, t);
    execute format('create trigger ba_%s_garde before insert or update on public.%I for each row execute function public.comptes_achats_garde()', t, t);
  end loop;
end $$;

-- ------------------------------------------------------------------ 4. LA réponse de chaque endroit d'une facture (écrite une fois : écran, tableau, automatique)
-- Une rangée « facture », puis une par ligne en cours. etat : valide (choisi ici) | propose | herite (suit la facture) | par_ligne (facture : chaque ligne a déjà le sien) | a_choisir.
-- confirme : le compte montré a été choisi, ici ou au-dessus. source (d'une proposition) : carnet | habituel | suggestion. raison (à choisir) : sans_ia | plusieurs | aucun.
-- lien_* : le lien du carnet pour cet article (une ligne seulement), ou rien : il naîtra du prochain choix si `retenable`.
create or replace function public.comptes_de_facture(p_facture_id uuid)
returns table(endroit text, ligne_id uuid, "position" integer, designation text, montant_ht numeric, categorie text, etat text, compte_id uuid, confirme boolean, source text, raison text,
              reponse text, ordre bigint, origine text, choisi_par text, fournisseur_id uuid, cle text, lien_id uuid, lien_compte_id uuid, mode_ia text, validations_de_suite integer, retenable boolean)
language sql   -- volatile (défaut), comme 136 et 177 : une fonction qui lit des tables n'est pas « stable »
set search_path = public, pg_temp as $$
  with four as materialized (select public.fournisseur_lu_facture(p_facture_id) as id),
  rangees as materialized (select a.* from public.v_affectation_lignes a where a.facture_id = p_facture_id),
  lignes as materialized (
    select distinct on (a.ligne_id) a.ligne_id, a."position", a.montant_ht, a.categorie, d.designation, public.cle_article_compte(d.reference_fournisseur, d.designation) as cle
      from rangees a join public.lignes_facture_detail d on d.id = a.ligne_id where a.rangee = 'ligne' order by a.ligne_id),
  -- La catégorie de toute la facture : celle qui est posée dessus, sinon celle que TOUTES ses lignes partagent.
  catf as materialized (
    select case when q.reponse = 'categorie' then q.categorie
                else (select min(l.categorie) from lignes l having count(*) = count(l.categorie) and count(distinct l.categorie) = 1) end as categorie
      from (select 1) u left join lateral (select a.reponse, a.categorie from public.affectations_achats a where a.facture_id = p_facture_id and a.question = 'quoi' and a.niveau = 'facture'
                                            order by a.ordre desc limit 1) q on true),
  choix as materialized (select distinct on (c.ligne_id) c.* from public.comptes_factures c where c.facture_id = p_facture_id order by c.ligne_id, c.ordre desc),
  liens as materialized (select n.*, c.archive_le is null as en_service from public.carnet_comptes n join public.comptes_comptables c on c.id = n.compte_id
                          where n.fournisseur_id = (select f.id from four f) and n.archive_le is null and n.cle in (select l.cle from lignes l)),
  habituels as materialized (select k.categorie, public.compte_habituel(k.categorie) as compte_id,
                                    (select count(*) from public.comptes_comptables c where c.utile and c.archive_le is null and k.categorie = any (c.categories)) as nb
                               from (select l.categorie from lignes l where l.categorie is not null union select f.categorie from catf f where f.categorie is not null) k),
  -- Chaque ligne : son choix, son lien, et ce qui est proposé. `propre` : sa catégorie n'est pas celle de la facture, elle ne suit donc pas la facture d'office.
  bl as materialized (
    select l.*, c.reponse, c.compte_id as choisi, c.ordre, c.origine, c.cree_par, n.id as lien_id, n.compte_id as lien_compte_id, n.mode_ia, h.nb as nb_habituels, p.source, p.compte_id as propose,
           coalesce(n.mode_ia, '') = 'sans_ia' as sans_ia, l.categorie is not null and l.categorie is distinct from f.categorie as propre
      from lignes l cross join catf f
      left join choix c on c.ligne_id = l.ligne_id
      left join liens n on n.cle = l.cle
      left join habituels h on h.categorie = l.categorie and l.categorie is distinct from f.categorie
      left join lateral (
        select x.source, x.compte_id
          from (values ('carnet'::text, case when n.en_service then n.compte_id end), ('habituel', h.compte_id),
                       ('suggestion', case when n.id is null and l.cle is not null then public.compte_suggere((select f4.id from four f4), l.cle) end)) x(source, compte_id)
         where x.compte_id is not null and array_position(public.ordre_sources_comptes(), x.source) is not null
         order by array_position(public.ordre_sources_comptes(), x.source) limit 1) p on coalesce(n.mode_ia, '') <> 'sans_ia'),
  -- Toute la facture. du_carnet : toutes ses lignes sont au carnet, avec le même compte.
  bf as materialized (
    select f.categorie, c.reponse, c.compte_id as choisi, c.ordre, c.origine, c.cree_par, h.nb as nb_habituels, p.source, p.compte_id as propose,
           exists (select 1 from bl) and not exists (select 1 from bl b where b.choisi is null and (b.reponse = 'comme_au_dessus' or b.source is distinct from 'carnet'))
             and not exists (select 1 from rangees r where r.rangee <> 'ligne' and coalesce(r.part_montant_ht, 0) <> 0) as toutes_les_lignes
      from catf f
      left join choix c on c.ligne_id is null
      left join habituels h on h.categorie = f.categorie
      left join lateral (
        select x.source, x.compte_id
          from (values ('carnet'::text, (select min(b.propose::text)::uuid from bl b having count(*) > 0 and count(*) = count(*) filter (where b.source = 'carnet') and count(distinct b.propose) = 1)),
                       ('habituel', h.compte_id)) x(source, compte_id)
         where x.compte_id is not null and array_position(public.ordre_sources_comptes(), x.source) is not null
         order by array_position(public.ordre_sources_comptes(), x.source) limit 1) p on true),
  facture as materialized (
    select b.*, case when b.choisi is not null then 'valide'
                     -- Une seule réponse du carnet pour toutes les lignes, et rien de choisi sur une ligne : elle se propose pour toute la facture. Sinon chaque ligne a la sienne.
                     when b.source = 'carnet' and not exists (select 1 from bl x where x.choisi is not null) then 'propose'
                     when b.toutes_les_lignes then 'par_ligne'
                     when b.propose is not null then 'propose' else 'a_choisir' end as etat
      from bf b),
  resultat as (
    select b.*, f.choisi is not null as facture_choisie, case f.etat when 'valide' then f.choisi when 'propose' then f.propose end as compte_facture,
           case when b.choisi is not null then 'valide'
                when b.reponse = 'comme_au_dessus' then 'herite'
                when b.propose is not null then case when b.propose = case f.etat when 'valide' then f.choisi when 'propose' then f.propose end then 'herite' else 'propose' end
                when b.propre or b.sans_ia then 'a_choisir'
                else 'herite' end as etat
      from bl b cross join facture f)
  select 'facture', null::uuid, null::integer, null::text, null::numeric, f.categorie, f.etat, case f.etat when 'valide' then f.choisi when 'propose' then f.propose end, f.etat = 'valide',
         case when f.etat = 'propose' then f.source end, case when f.etat = 'a_choisir' then case when coalesce(f.nb_habituels, 0) > 1 then 'plusieurs' else 'aucun' end end,
         f.reponse, f.ordre, f.origine, f.cree_par, f4.id, null::text, null::uuid, null::uuid, null::text, 0, false
    from facture f cross join four f4
  union all
  select 'ligne:' || r.ligne_id, r.ligne_id, r."position", r.designation, r.montant_ht, r.categorie, r.etat,
         case r.etat when 'valide' then r.choisi when 'propose' then r.propose when 'herite' then r.compte_facture end,
         r.etat = 'valide' or (r.etat = 'herite' and r.facture_choisie), case when r.etat = 'propose' then r.source end,
         case when r.etat = 'a_choisir' then case when r.sans_ia then 'sans_ia' when coalesce(r.nb_habituels, 0) > 1 then 'plusieurs' else 'aucun' end end,
         r.reponse, r.ordre, r.origine, r.cree_par, f4.id, r.cle, r.lien_id, r.lien_compte_id, r.mode_ia,
         case when r.lien_id is null then 0 else public.validations_de_suite_compte(r.lien_id) end, coalesce(f4.id is not null and r.cle is not null, false)
    from resultat r cross join four f4
$$;

create or replace view public.v_comptes_facture with (security_invoker = true) as
select i.espace_id, i.id as facture_id, c.endroit, c.ligne_id, c."position", c.montant_ht, c.categorie, c.etat, c.compte_id, c.confirme, c.source, c.raison, c.reponse, c.ordre, c.origine,
       c.choisi_par, c.designation, c.lien_id, c.lien_compte_id, c.mode_ia, c.validations_de_suite, c.retenable
  from public.factures_identite i cross join lateral public.comptes_de_facture(i.id) c;
comment on view public.v_comptes_facture is 'Le compte de toute une facture et de chacune de ses lignes : choisi, proposé, repris de la facture ou à choisir, avec le lien du carnet et son étoile. À lire pour UNE facture.';

create or replace view public.v_comptes_comptables with (security_invoker = true) as
select c.espace_id, c.id, c.numero, c.libelle, c.utile, c.categories, c.archive_le is not null as archive from public.comptes_comptables c;
comment on view public.v_comptes_comptables is 'Les comptes de l''espace : la liste courte (utile) et les autres. Un compte archivé reste lisible (il a pu être choisi), il ne se choisit plus.';

-- Le carnet, tel que les Réglages le montrent : les liens en vigueur, leur étoile, leur suite, et combien de factures ont reçu « autre chose ».
create or replace view public.v_carnet_comptes with (security_invoker = true) as
select n.espace_id, n.id, n.fournisseur_id, f.nom as fournisseur_nom, n.code, n.designation, n.compte_id, c.numero as compte_numero, c.libelle as compte_libelle, c.archive_le is not null as compte_archive,
       n.mode_ia, public.validations_de_suite_compte(n.id) as validations_de_suite,
       (select count(distinct v.facture_id)::integer from public.carnet_comptes_verdicts v where v.lien_id = n.id and v.verdict = 'valide') as valides,
       (select count(distinct v.facture_id)::integer from public.carnet_comptes_verdicts v where v.lien_id = n.id and v.verdict = 'autre') as autres,
       n.cree_le, n.cree_par
  from public.carnet_comptes n
  join public.fournisseurs f on f.id = n.fournisseur_id
  join public.comptes_comptables c on c.id = n.compte_id
 where n.archive_le is null;
comment on view public.v_carnet_comptes is 'Le carnet des comptes en vigueur : fournisseur, article, compte, étoile. Montré dans les Réglages des achats.';

-- Le tableau : une rangée par morceau de montant (v_affectation_lignes, 100 : une part de ligne, une facture sans ligne, le reste non réparti), avec son mois, son compte, son fournisseur, son
-- chantier et sa catégorie. MOIS = celui de la DATE DE LA FACTURE. Un avoir compte en moins. Factures rejetées et archivées : absentes. Factures de test : marquées.
create or replace view public.v_comptes_montants with (security_invoker = true) as
select i.espace_id, i.id as facture_id, f.numero, f.date_facture, date_trunc('month', f.date_facture)::date as mois, f.type_document, f.fournisseur, f.statut,
       a.rangee, a.ligne_id, a."position", a.ou, a.chantier_id, ch.nom as chantier_nom, a.categorie,
       c.compte_id, k.numero as compte_numero, k.libelle as compte_libelle, case when c.compte_id is null then 'a_choisir' when c.confirme then 'valide' else 'propose' end as etat_compte,
       case when f.type_document = 'avoir' then -1 else 1 end * a.part_montant_ht as montant_ht,
       exists (select 1 from public.v_factures_test t where t.facture_id = i.id) as test
  from public.factures_identite i
  join public.factures f on f.id = i.id
  join public.v_affectation_lignes a on a.facture_id = i.id
  join lateral (select c0.* from public.comptes_de_facture(i.id) c0) c on c.ligne_id is not distinct from a.ligne_id
  left join public.comptes_comptables k on k.id = c.compte_id
  left join public.chantiers ch on ch.id = a.chantier_id
 where i.archive_le is null and f.statut <> 'refusee';
comment on view public.v_comptes_montants is 'Chaque montant HT d''achat avec son mois (date de la facture), son compte, son fournisseur, son chantier et sa catégorie. À lire par mois ou par année.';

-- ------------------------------------------------------------------ 5. Ce qu'un choix apprend
create or replace function public.carnet_noter_verdict(p_lien_id uuid, p_facture_id uuid, p_ligne_id uuid, p_verdict text) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_dernier text; v_verdict text := p_verdict;
begin
  select v.verdict into v_dernier from public.carnet_comptes_verdicts v where v.lien_id = p_lien_id and v.facture_id = p_facture_id and v.ligne_id = p_ligne_id order by v.ordre desc limit 1;
  if v_dernier is null and p_verdict = 'aucun' then return; end if;
  -- Un lien né sur cette facture n'y est jamais « validé » : ce serait le même choix compté deux fois.
  if v_verdict = 'valide' and exists (select 1 from public.carnet_comptes_verdicts v where v.lien_id = p_lien_id and v.facture_id = p_facture_id and v.verdict = 'appris') then v_verdict := 'appris'; end if;
  if v_verdict is not distinct from v_dernier then return; end if;
  insert into public.carnet_comptes_verdicts (lien_id, facture_id, ligne_id, verdict) values (p_lien_id, p_facture_id, p_ligne_id, v_verdict);
end $$;

-- Retient « l'article de cette ligne → ce compte », et note le verdict. Un autre compte était retenu : le dernier choix prend sa place. Un lien « sans IA » ne bouge pas.
create or replace function public.carnet_retenir(p_fournisseur_id uuid, p_facture_id uuid, p_ligne_id uuid, p_compte_id uuid, p_verdict text) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_l record; v_n record; v_id uuid;
begin
  if p_fournisseur_id is null or p_compte_id is null then return; end if;
  select d.reference_fournisseur as code, d.designation, public.cle_article_compte(d.reference_fournisseur, d.designation) as cle into v_l from public.lignes_facture_detail d where d.id = p_ligne_id;
  if v_l.cle is null then return; end if;
  select n.id, n.compte_id, n.mode_ia into v_n from public.carnet_comptes n where n.fournisseur_id = p_fournisseur_id and n.cle = v_l.cle and n.archive_le is null for update;
  if found then
    if v_n.mode_ia = 'sans_ia' then return; end if;
    if v_n.compte_id = p_compte_id then perform public.carnet_noter_verdict(v_n.id, p_facture_id, p_ligne_id, 'valide'); return; end if;
    update public.carnet_comptes set archive_le = now(), archive_par = public.utilisateur_courant() where id = v_n.id;
  end if;
  insert into public.carnet_comptes (fournisseur_id, cle, code, designation, compte_id)
  values (p_fournisseur_id, v_l.cle, left(nullif(btrim(v_l.code), ''), 80), left(coalesce(nullif(btrim(v_l.designation), ''), btrim(v_l.code)), 300), p_compte_id)
    on conflict (espace_id, fournisseur_id, cle) where archive_le is null do nothing returning id into v_id;
  if v_id is not null then perform public.carnet_noter_verdict(v_id, p_facture_id, p_ligne_id, p_verdict); end if;
end $$;

-- ------------------------------------------------------------------ 6. Les gestes d'une personne (droits de l'appelant ; rôle porte seulement)
-- p_reponse : compte (avec p_compte_id) | comme_au_dessus (une ligne suit la facture) | a_choisir (la case est vidée : elle retrouve sa proposition). p_ordre_vu : l'ordre lu à l'écran.
create or replace function public.affecter_compte(p_facture_id uuid, p_niveau text, p_ligne_id uuid, p_reponse text, p_compte_id uuid, p_ordre_vu bigint, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_archive timestamptz; v_a record; v_l record; v_v record; v_cible uuid; v_ordre bigint; v_id uuid; v_naissance text;
begin
  if not public.geste_d_une_personne() then
    raise exception 'Un compte se choisit à l''écran, par une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if btrim(coalesce(p_qui, '')) is distinct from public.utilisateur_courant() then
    raise exception 'Un compte est choisi par une personne' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  perform public.espace_obligatoire();
  if p_niveau is null or p_niveau not in ('facture', 'ligne') or p_reponse is null or p_reponse not in ('compte', 'comme_au_dessus', 'a_choisir') or (p_niveau = 'ligne') <> (p_ligne_id is not null)
     or (p_reponse = 'compte') <> (p_compte_id is not null) or (p_niveau = 'facture' and p_reponse = 'comme_au_dessus') then
    raise exception 'Cette réponse n''est pas permise à cet endroit' using errcode = 'P0001', detail = 'reponse_interdite';
  end if;
  select i.archive_le into v_archive from public.factures_identite i where i.id = p_facture_id for update;
  if not found then raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable'; end if;
  if public.statut_de_facture(p_facture_id)::text = 'refusee' then raise exception 'Cette facture est refusée' using errcode = 'P0001', detail = 'facture_refusee'; end if;
  if v_archive is not null then raise exception 'La facture est archivée' using errcode = 'P0001', detail = 'facture_archivee'; end if;
  if not public.assignations_ouvertes(p_facture_id) then raise exception 'D''abord les contrôles et l''agence' using errcode = 'P0001', detail = 'controles_d_abord'; end if;
  select * into v_a from public.comptes_de_facture(p_facture_id) c where c.ligne_id is not distinct from p_ligne_id;
  if not found then raise exception 'Cette ligne n''existe plus' using errcode = 'P0001', detail = 'ligne_inconnue'; end if;
  if v_a.ordre is distinct from p_ordre_vu then raise exception 'Ce compte vient de changer' using errcode = 'P0001', detail = 'a_change'; end if;
  if p_reponse = 'compte' then
    perform 1 from public.comptes_comptables c where c.id = p_compte_id and c.archive_le is null;
    if not found then raise exception 'Ce compte n''existe pas' using errcode = 'P0001', detail = 'compte_inconnu'; end if;
  end if;
  if (v_a.reponse = p_reponse and (p_reponse <> 'compte' or v_a.compte_id = p_compte_id)) or (p_reponse = 'a_choisir' and v_a.reponse is null) then
    return jsonb_build_object('resultat', 'deja_pose', 'ordre', v_a.ordre);
  end if;

  perform set_config('app.comptes_porte', 'personne', true);
  insert into public.comptes_factures (facture_id, niveau, ligne_id, reponse, compte_id) values (p_facture_id, p_niveau, p_ligne_id, p_reponse, p_compte_id) returning id, ordre into v_id, v_ordre;
  -- Une proposition acceptée telle quelle compte déjà comme une validation du lien qu'elle fait naître.
  v_naissance := case when v_a.etat = 'propose' and v_a.compte_id = p_compte_id then 'valide' else 'appris' end;

  if p_niveau = 'ligne' then
    v_cible := case p_reponse when 'compte' then p_compte_id when 'comme_au_dessus' then (select c.compte_id from public.comptes_de_facture(p_facture_id) c where c.ligne_id is null and c.confirme) end;
    -- Le lien qui proposait ici, et ceux déjà comptés ici : validés, ou « autre chose ». Un compte posé par l'automatique et changé par la personne : « autre chose ».
    for v_v in
      select n.id, n.compte_id from public.carnet_comptes n
       where (n.id = v_a.lien_id and n.mode_ia <> 'sans_ia' and (v_a.etat in ('propose', 'herite') or v_a.origine = 'automatique') and p_reponse <> 'a_choisir')
          or n.id in (select x.lien_id from public.carnet_comptes_verdicts x where x.facture_id = p_facture_id and x.ligne_id = p_ligne_id)
    loop
      perform public.carnet_noter_verdict(v_v.id, p_facture_id, p_ligne_id, case when p_reponse = 'a_choisir' then 'aucun' when v_v.compte_id = v_cible then 'valide' else 'autre' end);
    end loop;
    if v_cible is not null then perform public.carnet_retenir(v_a.fournisseur_id, p_facture_id, p_ligne_id, v_cible, v_naissance); end if;
  else
    -- Toute la facture : seules les lignes SANS compte à elles sont regardées. Celles qui la suivent apprennent son compte ; un article dont le carnet dit autre chose garde sa proposition, sauf
    -- s'il venait d'être appris ici même (une erreur de clic se corrige), ou si une personne a dit « comme toute la facture ».
    for v_l in select c.* from public.comptes_de_facture(p_facture_id) c where c.ligne_id is not null and c.reponse is distinct from 'compte' order by c."position" loop
      if p_reponse = 'a_choisir' then
        for v_v in select distinct x.lien_id from public.carnet_comptes_verdicts x where x.facture_id = p_facture_id and x.ligne_id = v_l.ligne_id loop
          perform public.carnet_noter_verdict(v_v.lien_id, p_facture_id, v_l.ligne_id, 'aucun');
        end loop;
      elsif v_l.etat = 'herite'
            or (v_l.lien_id is not null and exists (select 1 from public.carnet_comptes_verdicts x where x.lien_id = v_l.lien_id and x.facture_id = p_facture_id and x.verdict in ('appris', 'valide'))
                and not exists (select 1 from public.carnet_comptes_verdicts x where x.lien_id = v_l.lien_id and x.facture_id <> p_facture_id)) then
        perform public.carnet_retenir(v_l.fournisseur_id, p_facture_id, v_l.ligne_id, p_compte_id, v_naissance);
      end if;
    end loop;
  end if;
  perform set_config('app.comptes_porte', '', true);
  perform public.journaliser_modification('factures', p_facture_id, 'modification', public.utilisateur_courant(), p_qui_id,
    jsonb_build_object('question', 'compte', 'niveau', p_niveau, 'ligne_id', p_ligne_id, 'reponse', v_a.reponse, 'compte_id', case when v_a.etat = 'valide' then v_a.compte_id end),
    jsonb_build_object('question', 'compte', 'niveau', p_niveau, 'ligne_id', p_ligne_id, 'reponse', p_reponse, 'compte_id', p_compte_id, 'id', v_id));
  return jsonb_build_object('resultat', 'ecrit', 'ordre', v_ordre);
end $$;

-- L'étoile d'un lien (même forme que regler_mode_choix_ia, 177 et 178) : elle vaut pour tout l'espace.
create or replace function public.regler_mode_compte(p_id uuid, p_mode text, p_mode_vu text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_mode text;
begin
  if not public.geste_d_une_personne() then raise exception 'Ce réglage se change à l''écran, par une personne' using errcode = 'P0001', detail = 'voie_refusee'; end if;
  if p_mode is null or p_mode not in ('auto', 'manuel', 'sans_ia') then raise exception 'Réglage inconnu' using errcode = 'P0001', detail = 'mode_invalide'; end if;
  select n.mode_ia into v_mode from public.carnet_comptes n where n.id = p_id and n.archive_le is null for update;
  if not found then raise exception 'Lien introuvable' using errcode = 'P0001', detail = 'nom_introuvable'; end if;
  if v_mode is distinct from p_mode_vu then raise exception 'Ce réglage vient de changer' using errcode = 'P0001', detail = 'a_change'; end if;
  if v_mode <> p_mode or p_mode = 'manuel' then
    perform set_config('app.comptes_porte', 'personne', true);
    update public.carnet_comptes set mode_ia = p_mode, auto_depuis = case when p_mode = 'auto' then now() end,
           suite_depuis = case when p_mode = 'manuel' then coalesce((select max(v.ordre) from public.carnet_comptes_verdicts v where v.lien_id = p_id), 0) else suite_depuis end
     where id = p_id;
    perform set_config('app.comptes_porte', '', true);
  end if;
  return p_id;
end $$;

-- Retirer un lien du carnet, depuis les Réglages : il est archivé, les comptes déjà choisis sur les factures ne bougent pas, et le prochain choix en fera naître un neuf.
create or replace function public.supprimer_lien_compte(p_id uuid) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
begin
  if not public.geste_d_une_personne() then raise exception 'Un lien se supprime dans les Réglages, par une personne' using errcode = 'P0001', detail = 'voie_refusee'; end if;
  perform 1 from public.carnet_comptes n where n.id = p_id and n.archive_le is null for update;
  if not found then raise exception 'Lien introuvable' using errcode = 'P0001', detail = 'nom_introuvable'; end if;
  perform set_config('app.comptes_porte', 'personne', true);
  update public.carnet_comptes set archive_le = now(), archive_par = public.utilisateur_courant() where id = p_id;
  perform set_config('app.comptes_porte', '', true);
  return p_id;
end $$;

-- ------------------------------------------------------------------ 7. L'automatique (voie et personne « robot:regles » seulement ; mêmes limites que le moteur des chantiers et des agences)
-- Factures arrivées après le réglage, ni rejetées ni archivées, contrôles passés (assignations_ouvertes), des 60 derniers jours. Un endroit où quelqu'un a déjà répondu, même vidé, est laissé ;
-- une facture où une PERSONNE a répondu pour « Toute la facture » est laissée en entier (et n'est pas prise dans la limite du passage).
-- Toute la facture d'un coup si le carnet propose le même compte partout et que toutes ces étoiles sont automatiques ; sinon ligne par ligne. Rend { cases, factures, erreurs }.
create or replace function public.valider_comptes_auto(p_max integer default 100) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_depuis timestamptz; v_f record; v_c record; v_id uuid; v_nb integer; v_cases integer := 0; v_factures integer := 0; v_erreurs integer := 0; v_etat text;
begin
  if public.par_ou_courant() is distinct from 'robot:regles' or public.utilisateur_courant() is distinct from 'robot:regles' then
    raise exception 'La validation automatique est réservée au robot des règles' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  select min(n.auto_depuis) into v_depuis from public.carnet_comptes n where n.mode_ia = 'auto' and n.archive_le is null;
  if v_depuis is null then return jsonb_build_object('cases', 0, 'factures', 0, 'erreurs', 0); end if;
  for v_f in
    -- « offset 0 » : le fournisseur (peu cher) d'abord ; le détail des comptes seulement pour les factures d'un fournisseur qui a une étoile automatique.
    select x.id, x.cree_le
      from (select i.id, i.cree_le, public.fournisseur_lu_facture(i.id) as four from public.factures_identite i
             where i.archive_le is null and i.cree_le >= greatest(v_depuis, now() - interval '60 days') offset 0) x
     where exists (select 1 from public.carnet_comptes n where n.fournisseur_id = x.four and n.mode_ia = 'auto' and n.archive_le is null and n.auto_depuis <= x.cree_le)
       and case when public.statut_de_facture(x.id)::text in ('a_valider', 'acceptee') and public.assignations_ouvertes(x.id)
                then exists (select 1 from public.comptes_de_facture(x.id) c join public.carnet_comptes n on n.id = c.lien_id
                              where c.reponse is null and not c.confirme and c.mode_ia = 'auto' and n.auto_depuis <= x.cree_le)
                 and not exists (select 1 from (select c.origine from public.comptes_factures c where c.facture_id = x.id and c.niveau = 'facture' order by c.ordre desc limit 1) d where d.origine = 'personne')
                else false end
     order by x.cree_le desc, x.id limit greatest(1, least(coalesce(p_max, 100), 500))
  loop
    begin
      v_nb := 0;
      perform 1 from public.factures_identite i where i.id = v_f.id for update skip locked;
      continue when not found;
      perform set_config('app.comptes_porte', 'automatique', true);
      for v_c in
        with c as materialized (select x.*, coalesce(n.mode_ia = 'auto' and n.auto_depuis <= v_f.cree_le and k.archive_le is null, false) as en_auto
                                  from public.comptes_de_facture(v_f.id) x left join public.carnet_comptes n on n.id = x.lien_id left join public.comptes_comptables k on k.id = n.compte_id),
        tout as (select c.* from c where c.ligne_id is null and c.etat = 'propose' and c.source = 'carnet' and c.reponse is null
                                     and not exists (select 1 from c l where l.ligne_id is not null and (not l.en_auto or l.reponse is not null)))
        select t.ligne_id, t.compte_id, t."position" from tout t
        union all
        select c.ligne_id, c.lien_compte_id, c."position" from c
         where c.ligne_id is not null and c.reponse is null and not c.confirme and c.en_auto and c.etat in ('propose', 'herite') and not exists (select 1 from tout)
           and not exists (select 1 from c f where f.ligne_id is null and f.reponse is not null and f.origine = 'personne')   -- relu sous le verrou : une personne a répondu pour toute la facture
         order by 3 nulls first
      loop
        insert into public.comptes_factures (facture_id, niveau, ligne_id, reponse, compte_id, origine)
        values (v_f.id, case when v_c.ligne_id is null then 'facture' else 'ligne' end, v_c.ligne_id, 'compte', v_c.compte_id, 'automatique') returning id into v_id;
        perform public.journaliser_modification('factures', v_f.id, 'modification', 'robot:regles', null, jsonb_build_object('question', 'compte', 'ligne_id', v_c.ligne_id, 'compte_id', null),
          jsonb_build_object('question', 'compte', 'ligne_id', v_c.ligne_id, 'reponse', 'compte', 'compte_id', v_c.compte_id, 'id', v_id, 'automatique', true));
        v_nb := v_nb + 1;
      end loop;
      if v_nb > 0 then v_cases := v_cases + v_nb; v_factures := v_factures + 1; end if;
    exception when others then
      get stacked diagnostics v_etat = returned_sqlstate;
      if v_etat in ('40001', '40P01', '57014', '55P03', '25P02') then raise; end if;   -- rendus tels quels : le passage suivant recommence
      v_erreurs := v_erreurs + 1;
    end;
    perform set_config('app.comptes_porte', '', true);
  end loop;
  perform set_config('app.comptes_porte', '', true);
  return jsonb_build_object('cases', v_cases, 'factures', v_factures, 'erreurs', v_erreurs);
end $$;

-- ------------------------------------------------------------------ 8. La relecture ne fait rien perdre (corps de 100 ; un ajout marqué « 181 »)
create or replace function public.facture_a_lignes_affectees(p_facture_id uuid) returns boolean
language sql
set search_path = public, pg_temp as $$
  select exists (
    select 1 from (select distinct on (a.question, a.niveau, a.ligne_id, a.bon_numero) a.reponse, a.niveau, a.ligne_id, a.lignes_du_bon
                     from public.affectations_achats a
                    where a.facture_id = p_facture_id and a.niveau in ('ligne', 'bon')
                    order by a.question, a.niveau, a.ligne_id, a.bon_numero, a.ordre desc) x
     where x.reponse <> 'comme_au_dessus'
       and exists (select 1 from public.lignes_facture_lues l
                    where l.facture_id = p_facture_id and l.archive_le is null
                      and (case when x.niveau = 'ligne' then l.id = x.ligne_id else l.id = any (x.lignes_du_bon) end)))
  or exists (   -- 181 : une ligne en cours dont une PERSONNE a choisi ou vidé le compte (« Comme toute la facture » ne retient rien, comme dans 100 ; un compte posé par l'automatique se repose tout seul après une relecture)
    select 1 from (select distinct on (c.ligne_id) c.ligne_id, c.reponse, c.origine from public.comptes_factures c where c.facture_id = p_facture_id and c.niveau = 'ligne' order by c.ligne_id, c.ordre desc) y
      join public.lignes_facture_lues l on l.id = y.ligne_id and l.archive_le is null
     where y.reponse <> 'comme_au_dessus' and y.origine = 'personne')
$$;
-- La relecture par le code (corps de 141 ; un ajout marqué « 181 ») : une ligne dont une PERSONNE a choisi ou vidé le compte est gardée telle quelle, avec la raison « compte ».
create or replace function public.ligne_lue_touchee(p_ligne_id uuid) returns text
language sql stable
set search_path = public, pg_temp as $$
  select case
    when exists (select 1 from public.lignes_facture_corrigees c where c.ligne_id = p_ligne_id and cardinality(c.champs_corriges) > 0) then 'correction'
    when exists (select 1 from (select distinct on (a.question, a.ligne_id) a.reponse
                                  from public.affectations_achats a
                                 where a.niveau = 'ligne' and a.ligne_id = p_ligne_id
                                 order by a.question, a.ligne_id, a.ordre desc) x
                  where x.reponse <> 'comme_au_dessus') then 'reponse_ligne'
    when exists (select 1 from (select distinct on (a.question, a.bon_numero) a.reponse, a.lignes_du_bon
                                  from public.affectations_achats a
                                 where a.niveau = 'bon'
                                   and a.facture_id = (select l.facture_id from public.lignes_facture_lues l where l.id = p_ligne_id)
                                 order by a.question, a.bon_numero, a.ordre desc) x
                  where x.reponse <> 'comme_au_dessus' and p_ligne_id = any (x.lignes_du_bon)) then 'reponse_bon'
    when exists (select 1 from public.decisions_hausses d where d.ligne_origine_id = p_ligne_id) then 'hausse'
    when exists (select 1 from (select distinct on (c.ligne_id) c.reponse, c.origine from public.comptes_factures c   -- 181
                                 where c.niveau = 'ligne' and c.ligne_id = p_ligne_id order by c.ligne_id, c.ordre desc) y
                  where y.reponse <> 'comme_au_dessus' and y.origine = 'personne') then 'compte'
  end
$$;
comment on function public.ligne_lue_touchee(uuid) is 'Relecture par le code (141, complétée par 181) : la raison pour laquelle une ligne lue porte un geste d''une personne (correction, reponse_ligne, reponse_bon, hausse, compte), ou vide. Lecture seule, droits de l''appelant.';

-- ------------------------------------------------------------------ 9. Les droits (à CHAQUE passage). n8n et les robots : aucun, sauf lire comptes_factures (les gardes de la relecture, ci-dessus).
revoke all on public.comptes_comptables, public.carnet_comptes, public.carnet_comptes_verdicts, public.comptes_factures, public.v_comptes_facture, public.v_comptes_comptables, public.v_carnet_comptes,
  public.v_comptes_montants from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.comptes_comptables, public.v_comptes_facture, public.v_comptes_comptables, public.v_carnet_comptes, public.v_comptes_montants to porte;
grant select, insert on public.carnet_comptes, public.carnet_comptes_verdicts, public.comptes_factures to porte;
grant update (mode_ia, suite_depuis, auto_depuis, archive_le, archive_par) on public.carnet_comptes to porte;
grant select on public.comptes_factures to robot_reflets, indicateurs, robot_lecture;
do $$
declare f text;
begin
  execute 'grant usage on sequence ' || pg_get_serial_sequence('public.carnet_comptes_verdicts', 'ordre') || ', ' || pg_get_serial_sequence('public.comptes_factures', 'ordre') || ' to porte';
  execute 'revoke all on function public.charger_comptes(jsonb) from public, porte, indicateurs, robot_reflets, robot_courrier, robot_lecture';
  foreach f in array array['cle_article_compte(text, text)', 'compte_habituel(text)', 'compte_suggere(uuid, text)', 'ordre_sources_comptes()', 'validations_de_suite_compte(uuid)', 'comptes_achats_garde()',
                           'comptes_de_facture(uuid)', 'carnet_noter_verdict(uuid, uuid, uuid, text)', 'carnet_retenir(uuid, uuid, uuid, uuid, text)',
                           'affecter_compte(uuid, text, uuid, text, uuid, bigint, text, uuid)', 'regler_mode_compte(uuid, text, text)', 'supprimer_lien_compte(uuid)', 'valider_comptes_auto(integer)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 10. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('comptes_comptables', 'source', null, null, false, 'Les comptes de la comptabilité de l''espace (numéro et nom), donnés par son comptable. La liste courte sert à l''étape « Comptes » d''une facture.',
   'Un compte est unique par son numéro dans l''espace (index comptes_comptables_numero_unique) ; la liste se recharge en entier, elle ne se modifie pas à l''écran.'),
  ('carnet_comptes', 'source', null, null, false, 'Le carnet des comptes : chez un fournisseur, un article désigne un compte. Appris des choix des personnes ; le dernier choix remplace le lien.',
   'Un seul lien en vigueur par fournisseur et par article (index carnet_comptes_en_vigueur) ; les anciens liens archivés portent la même clé.'),
  ('carnet_comptes_verdicts', 'source', null, null, false, 'Ce qu''une personne a fait de la proposition d''un lien du carnet des comptes, ligne par ligne. Écrit tout seul au moment du choix.',
   'Un historique en ajout seul : plusieurs lignes par endroit (la dernière fait foi), donc pas de clé unique.'),
  ('comptes_factures', 'source', null, null, false, 'Le compte choisi pour toute une facture, ou pour une ligne qui diffère. Écrit depuis la fiche de la facture, ou par l''étoile « automatique ».',
   'Plusieurs lignes par endroit sont normales (ajout seul : chaque changement est une ligne de plus) ; la réponse courante est la ligne au plus grand ordre.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_liste_tables_journal();
do $$ declare t text; begin
  foreach t in array array['comptes_comptables', 'carnet_comptes', 'carnet_comptes_verdicts', 'comptes_factures'] loop
    perform public.poser_listes_socle(t); perform public.poser_par_ou(t); perform public.poser_id_fige(t);
  end loop;
end $$;
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = case objet when 'comptes_comptables' then 'La liste des comptes vient du comptable : elle se charge en une fois.'
    else 'Ces lignes s''écrivent toutes seules quand une personne choisit un compte sur la fiche d''une facture.' end
 where objet in ('comptes_comptables', 'carnet_comptes', 'carnet_comptes_verdicts', 'comptes_factures') and espace_id = public.espace_courant();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select x.o, x.c, 'saisi', 'non', x.p, true
  from (select 'comptes_comptables' as o, unnest(array['numero', 'libelle', 'utile', 'categories', 'archive_le']) as c, 'La liste des comptes vient du comptable : elle se recharge, elle ne se modifie pas ici.' as p
        union all select 'carnet_comptes', unnest(array['fournisseur_id', 'cle', 'code', 'designation', 'compte_id', 'archive_le']), 'Un lien ne se modifie pas : choisis un autre compte sur une facture, il prendra sa place.'
        union all select 'carnet_comptes', unnest(array['mode_ia', 'suite_depuis', 'auto_depuis']), 'L''étoile d''un lien se change sur la fiche d''une facture ou dans les Réglages.'
        union all select 'carnet_comptes_verdicts', unnest(array['lien_id', 'facture_id', 'ligne_id', 'verdict', 'archive_le']), 'Écrit tout seul au moment du choix : il ne se modifie pas.'
        union all select 'comptes_factures', unnest(array['facture_id', 'niveau', 'ligne_id', 'reponse', 'compte_id', 'origine', 'archive_le']), 'Un compte choisi ne se modifie jamais : on en choisit un autre sur la fiche de la facture.') x
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
