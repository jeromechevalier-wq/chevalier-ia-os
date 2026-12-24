-- 190 : LA MÉMOIRE DES CATÉGORIES : « chez ce fournisseur, cet article → cette catégorie » (étape « Chantier » d'une facture d'achat ; essai et réponses du propriétaire du 24/12/2026).
-- PAS ENCORE INSTALLÉE. À installer APRÈS 073, 100, 136, 145, 177 et 178 (garde en tête ; 181 n'est pas demandée) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), comptages avant et après (affectations_achats, factures_identite, lignes_facture_lues inchangées). Le code marche sans elle. Rejouable.
-- Modifie des données existantes : NON (deux tables neuves, vides). Aucune fonction « security definer ». AUCUN APPEL À UNE IA : la mémoire est apprise des choix des personnes, à partir de
-- l'installation (pas de reprise des anciennes factures).
--
-- APRÈS UN REJEU DE 100 : REJOUER 178 PUIS 190 PUIS 197 DANS LA MÊME TRANSACTION (sinon la mémoire des catégories n'apprend plus rien ; rien d'autre ne casse).
-- MIGRATIONS QUI REDÉFINISSENT affecter_facture, DANS L'ORDRE DE REJEU : 100, puis 190. Une migration suivante qui la redéfinit part du corps de 190 et s'ajoute à cette liste.
--
-- CE QUI S'APPREND (retenir_categorie_du_geste ; le geste d'une personne sur la question « Quoi ? », par l'écran ou son assistant)
--   1. SUR UNE LIGNE : la catégorie que la ligne montre après le geste devient l'habitude de son article : choisie, suggestion validée, « Comme le bon », même valeur que le bon, ou choix répété.
--      Une autre habitude était retenue : l'ancien lien reçoit « autre » et est archivé, un lien neuf naît en « je valide moi-même » (LE DERNIER CHOIX GAGNE).
--   2. SUR UN BON OU TOUTE LA FACTURE : les articles des lignes qui suivent. Article inconnu : retenu. Même habitude : une validation. Une autre habitude : RIEN, la ligne garde sa suggestion,
--      SAUF si cette habitude est née sur CETTE facture et qu'aucune autre facture n'en a rien dit : c'est une correction, elle la remplace (décision du propriétaire du 24/12/2026).
--   3. Un lien « sans IA » ne bouge pas. Une ligne de l'endroit du geste qui n'a plus de catégorie (« À choisir », ou « Comme au-dessus » sans rien au-dessus) : ce qui était compté ne compte plus.
--   4. Rien pour une ligne sans code ni désignation, vide, ou toute sur « Aucun chantier », ni chez un fournisseur non reconnu.
-- POURQUOI DANS affecter_facture et pas dans un déclencheur : deux de ses trois sorties n'écrivent rien dans affectations_achats (« déjà posé », « même valeur qu'au-dessus »), et la règle 1 vaut
--   pour elles. Le corps est celui de 100, mot pour mot ; seuls ajouts, marqués « 190 » : l'appel avant chaque sortie. UN CHOIX N'EST JAMAIS REFUSÉ À CAUSE DE LA MÉMOIRE : une erreur inattendue
--   devient un avertissement (les erreurs de verrou et de sérialisation sont rendues telles quelles).
--
-- CE QUI EST MONTRÉ : categories_de_facture (l'ordre des règles est écrit au-dessus d'elle). Une suggestion n'est JAMAIS écrite : la valider est le geste ordinaire affecter_facture ; elle ne change
--   aucun chiffre. L'étoile « automatique » se range déjà ; rien n'est posé sans clic (l'automatique viendra dans une autre migration).
-- SÉPARÉE DES COMPTES (181) : aucune clé étrangère vers le carnet des comptes, aucune fonction ne lit l'un pour écrire l'autre.
-- Retour arrière : scripts/190-revenir.sql (aucune ligne effacée).

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.affectations_achats') is null or to_regprocedure('public.affecter_facture(uuid,text,text,text,uuid,integer,text,uuid,text,jsonb,bigint,uuid,text,uuid)') is null
     or to_regprocedure('public.norme_nom_chantier(text)') is null or to_regclass('public.v_factures_test') is null or to_regprocedure('public.geste_d_une_personne()') is null
     or to_regprocedure('public.fournisseur_lu_facture(uuid)') is null or to_regprocedure('public.validations_de_suite(uuid)') is null
     or to_regprocedure('public.reference_utile(uuid,text,text)') is null then
    raise exception '190 demande les migrations 073, 100, 136, 145, 177 et 178';
  end if;
end $$;
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les deux tables
-- LA CLÉ D'UN ARTICLE chez un fournisseur : son code s'il désigne vraiment un produit (reference_utile, 073 : ni un code d'un ou deux chiffres, ni un code écarté), sinon sa désignation (majuscules,
-- accents et ponctuation ignorés). Sans cela, tous les produits imprimés avec le même code « 9 » auraient la même habitude. Pour un vrai code, la même clé que le carnet des comptes
-- (cle_article_compte, 181), écrite ici pour ne pas dépendre de lui ; un test compare les deux. Rien d'utilisable : pas de clé, rien n'est retenu.
create or replace function public.cle_article_lu(p_fournisseur_id uuid, p_code text, p_designation text) returns text
language sql   -- volatile (défaut) : elle lit des tables, par reference_utile
set search_path = public, pg_temp as $$
  select left(coalesce('c:' || case when public.reference_utile(p_fournisseur_id, p_code, public.normaliser_texte(p_designation)) is not null then public.norme_nom_chantier(p_code) end,
                       'd:' || public.norme_nom_chantier(p_designation)), 300)
$$;

create table if not exists public.carnet_categories (
  id uuid primary key default gen_random_uuid(),
  fournisseur_id uuid not null,
  cle text not null,                                -- cle_article_lu : « c: » et le code, ou « d: » et la désignation
  code text,                                        -- le code tel qu'il est écrit sur la facture du premier choix ; vide s'il ne compte pas (073)
  designation text not null,                        -- la désignation, pareil
  categorie text not null,
  mode_ia text not null default 'manuel',
  suite_depuis bigint not null default 0,
  auto_depuis timestamptz
);
select public.poser_socle('carnet_categories');
alter table public.carnet_categories drop constraint if exists carnet_categories_fournisseur_fk;
alter table public.carnet_categories add constraint carnet_categories_fournisseur_fk foreign key (espace_id, fournisseur_id) references public.fournisseurs (espace_id, id);
select public.poser_contrainte_liste('carnet_categories', 'carnet_categories_categorie_liste', 'categorie = any (public.liste_categories_affectation())');
select public.poser_contrainte_liste('carnet_categories', 'carnet_categories_mode_liste', 'mode_ia = any (array[''auto'', ''manuel'', ''sans_ia''])');
select public.poser_contrainte_liste('carnet_categories', 'carnet_categories_cle_format', 'cle ~ ''^[cd]:.'' and char_length(cle) <= 300');
create unique index if not exists carnet_categories_en_vigueur on public.carnet_categories (espace_id, fournisseur_id, cle) where archive_le is null;
create index if not exists carnet_categories_cle_idx on public.carnet_categories (espace_id, fournisseur_id, cle);
comment on table public.carnet_categories is 'La mémoire des catégories : chez un fournisseur, un article (son code, sinon sa désignation) désigne une catégorie. Apprise des choix des personnes ; le dernier choix remplace le lien.';
comment on column public.carnet_categories.mode_ia is 'L''étoile du lien, partagée par tout l''espace : manuel (une personne valide, le départ), auto (à poser sans clic, quand l''automatique existera), sans_ia (rien n''est suggéré).';
comment on column public.carnet_categories.suite_depuis is 'Les validations d''avant ce numéro d''ordre ne comptent plus dans la suite : une personne a dit « je valide moi-même ».';
comment on column public.carnet_categories.auto_depuis is 'Quand l''étoile a été mise en automatique ; vide sinon.';

create table if not exists public.carnet_categories_verdicts (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  lien_id uuid not null,
  facture_id uuid not null,
  ligne_id uuid not null,
  verdict text not null                             -- appris | valide | autre | aucun (mêmes mots que choix_ia_verdicts, 177)
);
select public.poser_socle('carnet_categories_verdicts');
alter table public.carnet_categories_verdicts drop constraint if exists carnet_categories_verdicts_lien_fk;
alter table public.carnet_categories_verdicts add constraint carnet_categories_verdicts_lien_fk foreign key (espace_id, lien_id) references public.carnet_categories (espace_id, id);
alter table public.carnet_categories_verdicts drop constraint if exists carnet_categories_verdicts_facture_fk;
alter table public.carnet_categories_verdicts add constraint carnet_categories_verdicts_facture_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
alter table public.carnet_categories_verdicts drop constraint if exists carnet_categories_verdicts_ligne_fk;
alter table public.carnet_categories_verdicts add constraint carnet_categories_verdicts_ligne_fk foreign key (espace_id, ligne_id) references public.lignes_facture_lues (espace_id, id);
select public.poser_contrainte_liste('carnet_categories_verdicts', 'carnet_categories_verdicts_verdict_liste', 'verdict = any (array[''appris'', ''valide'', ''autre'', ''aucun''])');
create index if not exists carnet_categories_verdicts_lien_idx on public.carnet_categories_verdicts (espace_id, lien_id, facture_id, ligne_id, ordre desc);
create index if not exists carnet_categories_verdicts_facture_idx on public.carnet_categories_verdicts (espace_id, facture_id, ligne_id);
drop trigger if exists carnet_categories_verdicts_ajout_seul on public.carnet_categories_verdicts;
create trigger carnet_categories_verdicts_ajout_seul before update on public.carnet_categories_verdicts for each row execute function public.ajout_seul();
comment on table public.carnet_categories_verdicts is 'Ce qu''une personne a fait de l''habitude d''un article, ligne par ligne. Ajout seul : la dernière ligne fait foi. Sert aux validations de suite.';

-- La suite : les FACTURES (pas les lignes) où ce lien a été validé depuis le dernier « autre choix » et depuis le dernier « je valide moi-même ».
create or replace function public.validations_de_suite_categorie(p_lien_id uuid) returns integer
language sql
set search_path = public, pg_temp as $$
  with d as (select distinct on (v.facture_id, v.ligne_id) v.facture_id, v.verdict, v.ordre from public.carnet_categories_verdicts v where v.lien_id = p_lien_id order by v.facture_id, v.ligne_id, v.ordre desc)
  select count(distinct d.facture_id)::integer from d
   where d.verdict = 'valide' and d.ordre > greatest(coalesce((select n.suite_depuis from public.carnet_categories n where n.id = p_lien_id), 0),
                                                      coalesce((select max(x.ordre) from d x where x.verdict = 'autre'), 0))
$$;

-- LE CADENAS : par les fonctions de ce fichier seulement (marque de session), au geste d'une personne. « geste » : un choix sur une facture (il ne fait que naître ou archiver un lien) ;
-- « reglage » : l'étoile et « Supprimer », par l'écran seulement.
create or replace function public.carnet_categories_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_par text := coalesce(current_setting('app.categories_porte', true), '');
  v_libres text[] := array['archive_le', 'archive_par', 'modifie_le', 'modifie_par', 'par_ou'];
begin
  if not public.geste_d_une_personne() or v_par not in ('geste', 'reglage')
     or (v_par = 'reglage' and (tg_op <> 'UPDATE' or tg_table_name <> 'carnet_categories' or coalesce(public.par_ou_courant(), '') <> 'ecran')) then
    raise exception 'Une catégorie se retient quand une personne la choisit sur la fiche d''une facture' using errcode = 'P0001', detail = 'categorie_par_la_fiche';
  end if;
  if tg_op = 'UPDATE' then
    if v_par = 'reglage' then v_libres := v_libres || array['mode_ia', 'suite_depuis', 'auto_depuis']; end if;
    if tg_table_name <> 'carnet_categories' or old.archive_le is not null or (to_jsonb(new) - v_libres) is distinct from (to_jsonb(old) - v_libres) then
      raise exception 'Un lien retenu ne se modifie pas : un autre choix en fait naître un nouveau' using errcode = 'P0001', detail = 'cle_metier_figee';
    end if;
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['carnet_categories', 'carnet_categories_verdicts'] loop
    execute format('drop trigger if exists ba_%s_garde on public.%I', t, t);
    execute format('create trigger ba_%s_garde before insert or update on public.%I for each row execute function public.carnet_categories_garde()', t, t);
  end loop;
end $$;

-- ------------------------------------------------------------------ 2. CE QUI EST MONTRÉ à chaque endroit d'une facture (écrit une fois : l'écran, et plus tard l'automatique)
-- endroit : « facture », « bon:<numéro> », « ligne:<id> ». L'ORDRE :
--   (1) `valide` : une personne a choisi une catégorie ici. « Comme au-dessus » choisi ici, avec une catégorie au-dessus : `herite`, rien n'est suggéré.
--   (2) `propose` : SUR UNE LIGNE, l'habitude de son article, si elle diffère de ce que la ligne reçoit d'au-dessus, même quand le bon a été choisi par une personne. SUR UN BON ou TOUTE LA
--       FACTURE sans choix : l'habitude commune, si TOUTES les lignes qui suivent en ont une, la même. Une habitude portée par le bon (ou la facture) n'est pas répétée sur ses lignes : une coche.
--   (3) `herite` : ce qui vient d'au-dessus ; (4) `a_choisir`.
-- Jamais de suggestion sans chantier (chantier_choisi faux), sur « Aucun chantier », ni pour un lien « sans IA » (raison : sans_chantier | sans_ia | au_dessus : elle est portée plus haut).
-- categorie : ce que la case montre (la suggestion si `propose`) ; categorie_sans_clic : ce qui compte aujourd'hui dans les chiffres. jamais_repondu : personne n'a rien répondu à cet endroit pour
-- « Quoi ? », même « À choisir » (l'automatique ne posera rien ailleurs). lien_* : une ligne seulement (un lien = un article).
create or replace function public.categories_de_facture(p_facture_id uuid)
returns table(endroit text, bon_numero text, ligne_id uuid, "position" integer, designation text, etat text, categorie text, categorie_sans_clic text, raison text, chantier_choisi boolean,
              reponse text, ordre bigint, choisi_par text, jamais_repondu boolean, fournisseur_id uuid, cle text, lien_id uuid, lien_categorie text, mode_ia text, validations_de_suite integer,
              auto_depuis timestamptz, retenable boolean)
language sql   -- volatile (défaut), comme 136, 177 et 181 : une fonction qui lit des tables n'est pas « stable »
set search_path = public, pg_temp as $$
  with four as materialized (select public.fournisseur_lu_facture(p_facture_id) as id),
  rangees as materialized (select a.ligne_id, a."position", a.rangee, a.ou, a.categorie, a.categorie_vient_de, a.categorie_utile from public.v_affectation_lignes a where a.facture_id = p_facture_id),
  bons as materialized (select btrim(b.numero) as numero, b.premiere_ligne, b.derniere_ligne, b.rang from public.bons_de_facture(p_facture_id) b),
  reponses as materialized (
    select distinct on (a.question, a.niveau, a.bon_numero, a.ligne_id) a.question, a.niveau, a.bon_numero, a.ligne_id, a.reponse, a.categorie, a.ordre, a.cree_par
      from public.affectations_achats a where a.facture_id = p_facture_id order by a.question, a.niveau, a.bon_numero, a.ligne_id, a.ordre desc),
  lignes as materialized (
    select a.ligne_id, min(a."position") as "position", min(a.categorie) as recue, min(a.categorie_vient_de) as vient_de, bool_and(a.categorie_utile) as utile, bool_or(a.ou = 'a_choisir') as sans_chantier
      from rangees a where a.rangee = 'ligne' group by a.ligne_id),
  bl as materialized (
    select l.*, d.designation, k.cle, b.numero as bon_numero, r.reponse, r.ordre, r.cree_par, coalesce(r.reponse = 'categorie', false) as propre,
           n.id as lien_id, n.categorie as lien_categorie, n.mode_ia, n.auto_depuis, case when l.utile and n.mode_ia <> 'sans_ia' then n.categorie end as habitude
      from lignes l
      join public.lignes_facture_detail d on d.id = l.ligne_id
      cross join lateral (select public.cle_article_lu((select f.id from four f), d.reference_fournisseur, d.designation) as cle) k
      left join lateral (select x.numero from bons x where not d.ajoutee_a_la_main and l."position" between x.premiere_ligne and x.derniere_ligne order by x.rang limit 1) b on true
      left join reponses r on r.question = 'quoi' and r.niveau = 'ligne' and r.ligne_id = l.ligne_id
      left join public.carnet_categories n on n.fournisseur_id = (select f.id from four f) and n.cle = k.cle and n.archive_le is null),
  -- Toute la facture. commune : l'habitude de TOUTES les lignes qui la suivent.
  bf as materialized (
    select r.reponse, r.ordre, r.cree_par, case when r.reponse = 'categorie' then r.categorie end as choisie, o.ou, c.commune,
           case when r.reponse is distinct from 'categorie' and o.ou not in ('a_choisir', 'aucun') then c.commune end as propose
      from (select coalesce(public.affectation_au_dessus(p_facture_id, 'ou', 'bon', null) ->> 'reponse', 'a_choisir') as ou) o
      left join reponses r on r.question = 'quoi' and r.niveau = 'facture'
      cross join (select case when count(*) = count(x.habitude) and count(distinct x.habitude) = 1 then min(x.habitude) end as commune
                    from bl x where not x.propre and x.utile and x.vient_de in ('facture', 'rien')) c),
  bb as materialized (
    select b.*, case when b.reponse is distinct from 'categorie' and b.ou not in ('a_choisir', 'aucun') and b.commune is distinct from b.recue and b.commune is distinct from b.propose_facture
                          and not (b.reponse is not distinct from 'comme_au_dessus' and b.recue is not null) then b.commune end as propose
      from (
        select n.numero, n.rang, r.reponse, r.ordre, r.cree_par, case when r.reponse = 'categorie' then r.categorie end as choisie, f.choisie as recue, f.propose as propose_facture,
               case when o.reponse is not null and o.reponse <> 'comme_au_dessus' then o.reponse else f.ou end as ou,
               (select case when count(*) = count(x.habitude) and count(distinct x.habitude) = 1 then min(x.habitude) end from bl x where x.bon_numero = n.numero and not x.propre and x.utile) as commune
          from (select b.numero, min(b.rang) as rang from bons b group by b.numero) n cross join bf f
          left join reponses r on r.question = 'quoi' and r.niveau = 'bon' and r.bon_numero = n.numero
          left join reponses o on o.question = 'ou' and o.niveau = 'bon' and o.bon_numero = n.numero) b),
  rl as materialized (
    select l.*, coalesce(l.habitude = b.propose, false) or coalesce(l.habitude = f.propose and l.vient_de in ('facture', 'rien'), false) as portee_plus_haut,
           not l.propre and l.habitude is not null and l.habitude is distinct from l.recue and not (l.reponse is not distinct from 'comme_au_dessus' and l.recue is not null) as differe
      from bl l cross join bf f left join bb b on b.numero = l.bon_numero)
  select 'facture', null::text, null::uuid, null::integer, null::text,
         case when f.choisie is not null then 'valide' when f.propose is not null then 'propose' else 'a_choisir' end, coalesce(f.choisie, f.propose), f.choisie,
         case when f.choisie is null and f.commune is not null and f.ou = 'a_choisir' then 'sans_chantier' end, f.ou <> 'a_choisir',
         f.reponse, f.ordre, f.cree_par, f.ordre is null, f4.id, null::text, null::uuid, null::text, null::text, 0, null::timestamptz, false
    from bf f cross join four f4
  union all
  select 'bon:' || b.numero, b.numero, null, null, null,
         case when b.choisie is not null then 'valide' when b.propose is not null then 'propose' when b.recue is not null then 'herite' else 'a_choisir' end, coalesce(b.choisie, b.propose, b.recue), coalesce(b.choisie, b.recue),
         case when b.choisie is null and b.propose is null and b.commune is distinct from b.recue and b.commune is not null
              then case when b.ou = 'a_choisir' then 'sans_chantier' when b.commune = b.propose_facture then 'au_dessus' end end, b.ou <> 'a_choisir',
         b.reponse, b.ordre, b.cree_par, b.ordre is null, f4.id, null, null, null, null, 0, null, false
    from bb b cross join four f4
  union all
  select 'ligne:' || l.ligne_id, l.bon_numero, l.ligne_id, l."position", l.designation, e.etat, case when e.etat = 'propose' then l.habitude else l.recue end, l.recue,
         case when l.propre or e.etat = 'propose' then null when l.mode_ia = 'sans_ia' then 'sans_ia' when l.differe and l.sans_chantier then 'sans_chantier' when l.differe then 'au_dessus' end, not l.sans_chantier,
         l.reponse, l.ordre, l.cree_par, l.ordre is null, f4.id, l.cle, l.lien_id, l.lien_categorie, l.mode_ia,
         case when l.lien_id is null then 0 else public.validations_de_suite_categorie(l.lien_id) end, l.auto_depuis, coalesce(f4.id is not null and l.cle is not null and l.utile, false)
    from rl l cross join four f4
    cross join lateral (select case when l.propre then 'valide' when l.differe and not l.sans_chantier and not l.portee_plus_haut then 'propose' when l.recue is not null then 'herite' else 'a_choisir' end as etat) e
$$;

create or replace view public.v_categories_facture with (security_invoker = true) as
select i.espace_id, i.id as facture_id, c.endroit, c.bon_numero, c.ligne_id, c."position", c.designation, c.etat, c.categorie, c.categorie_sans_clic, c.raison, c.chantier_choisi, c.reponse, c.ordre, c.choisi_par,
       c.jamais_repondu, c.cle, c.lien_id, c.lien_categorie, c.mode_ia, c.validations_de_suite, c.auto_depuis, c.retenable
  from public.factures_identite i cross join lateral public.categories_de_facture(i.id) c;
comment on view public.v_categories_facture is 'La catégorie de toute une facture, de chaque bon et de chaque ligne : choisie, suggérée d''après l''habitude, reprise d''au-dessus ou à choisir, avec le lien retenu et son étoile. À lire pour UNE facture.';

-- La mémoire telle que les Réglages la montrent. valides : les factures où CE lien est validé. autres : les factures où cet ARTICLE a reçu un autre choix que son habitude du moment. Un autre
-- choix archive le lien : le compteur suit donc l'article (fournisseur et clé), sinon il serait toujours à 0 ; il repart à 0 quand une personne supprime le lien (archivé sans « autre »).
create or replace view public.v_carnet_categories with (security_invoker = true) as
select n.espace_id, n.id, n.fournisseur_id, f.nom as fournisseur_nom, n.code, n.designation, n.categorie, n.mode_ia, public.validations_de_suite_categorie(n.id) as validations_de_suite,
       (select count(distinct d.facture_id)::integer
          from (select distinct on (v.facture_id, v.ligne_id) v.facture_id, v.verdict from public.carnet_categories_verdicts v where v.lien_id = n.id order by v.facture_id, v.ligne_id, v.ordre desc) d
         where d.verdict = 'valide') as valides,
       (select count(distinct v.facture_id)::integer
          from public.carnet_categories m join public.carnet_categories_verdicts v on v.lien_id = m.id and v.verdict = 'autre'
         where m.fournisseur_id = n.fournisseur_id and m.cle = n.cle
           and m.cree_le >= coalesce((select max(s.archive_le) from public.carnet_categories s where s.fournisseur_id = n.fournisseur_id and s.cle = n.cle and s.archive_le is not null
                                         and not exists (select 1 from public.carnet_categories_verdicts w where w.lien_id = s.id and w.verdict = 'autre')), '-infinity'::timestamptz)) as autres,
       n.cree_le, n.cree_par
  from public.carnet_categories n
  join public.fournisseurs f on f.id = n.fournisseur_id
 where n.archive_le is null;
comment on view public.v_carnet_categories is 'La mémoire des catégories en vigueur : fournisseur, article, catégorie, étoile, et ce que les personnes en ont fait. Montrée dans les Réglages des achats.';

-- ------------------------------------------------------------------ 3. CE QU'UN GESTE APPREND
create or replace function public.carnet_categories_noter(p_lien_id uuid, p_facture_id uuid, p_ligne_id uuid, p_verdict text) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_dernier text; v_verdict text := p_verdict;
begin
  select v.verdict into v_dernier from public.carnet_categories_verdicts v where v.lien_id = p_lien_id and v.facture_id = p_facture_id and v.ligne_id = p_ligne_id order by v.ordre desc limit 1;
  if v_dernier is null and p_verdict = 'aucun' then return; end if;
  -- Un lien né sur cette facture n'y est jamais « validé » : ce serait le même choix compté deux fois.
  if v_verdict = 'valide' and exists (select 1 from public.carnet_categories_verdicts v where v.lien_id = p_lien_id and v.facture_id = p_facture_id and v.verdict = 'appris') then v_verdict := 'appris'; end if;
  if v_verdict is not distinct from v_dernier then return; end if;
  insert into public.carnet_categories_verdicts (lien_id, facture_id, ligne_id, verdict) values (p_lien_id, p_facture_id, p_ligne_id, v_verdict);
end $$;

-- L'article d'UNE ligne et la catégorie qu'elle montre. p_remplacer : le geste portait sur la ligne elle-même (le dernier choix gagne) ; sinon une autre habitude ne bouge pas, sauf si elle est
-- née sur cette facture et qu'aucune autre facture n'en a rien dit (la personne corrige ce qu'elle vient de choisir).
-- Deux personnes font naître le même lien en même temps : un seul reste (index carnet_categories_en_vigueur).
create or replace function public.carnet_categories_retenir(p_fournisseur_id uuid, p_facture_id uuid, p_ligne_id uuid, p_categorie text, p_remplacer boolean) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_l record; v_n record; v_id uuid;
begin
  select d.reference_fournisseur as code, d.designation, public.cle_article_lu(p_fournisseur_id, d.reference_fournisseur, d.designation) as cle into v_l from public.lignes_facture_detail d where d.id = p_ligne_id;
  if v_l.cle is null or p_fournisseur_id is null or p_categorie is null then return; end if;
  select n.id, n.categorie, n.mode_ia into v_n from public.carnet_categories n where n.fournisseur_id = p_fournisseur_id and n.cle = v_l.cle and n.archive_le is null for update;
  if found then
    if v_n.mode_ia = 'sans_ia' then return; end if;
    if v_n.categorie = p_categorie then perform public.carnet_categories_noter(v_n.id, p_facture_id, p_ligne_id, 'valide'); return; end if;
    if not p_remplacer and (not exists (select 1 from public.carnet_categories_verdicts v where v.lien_id = v_n.id and v.facture_id = p_facture_id and v.verdict = 'appris')
                            or exists (select 1 from public.carnet_categories_verdicts v where v.lien_id = v_n.id and v.facture_id <> p_facture_id)) then return; end if;
    perform public.carnet_categories_noter(v_n.id, p_facture_id, p_ligne_id, 'autre');
    update public.carnet_categories set archive_le = now(), archive_par = public.utilisateur_courant() where id = v_n.id;
  end if;
  insert into public.carnet_categories (fournisseur_id, cle, code, designation, categorie)
  values (p_fournisseur_id, v_l.cle, case when v_l.cle like 'c:%' then left(nullif(btrim(v_l.code), ''), 80) end, left(coalesce(nullif(btrim(v_l.designation), ''), btrim(v_l.code)), 300), p_categorie)
    on conflict (espace_id, fournisseur_id, cle) where archive_le is null do nothing returning id into v_id;
  if v_id is not null then perform public.carnet_categories_noter(v_id, p_facture_id, p_ligne_id, 'appris'); end if;
end $$;

-- Appelée par affecter_facture, juste avant chacune de ses trois sorties (p_resultat : deja_pose | comme_au_dessus | ecrit), pour la question « Quoi ? ». Elle lit ce que chaque ligne MONTRE APRÈS le
-- geste (une seule lecture de v_affectation_lignes). Elle n'écrit jamais dans affectations_achats. À faire évoluer ICI : affecter_facture n'aura pas à être redéfinie.
create or replace function public.retenir_categorie_du_geste(p_facture_id uuid, p_niveau text, p_bon_numero text, p_ligne_id uuid, p_reponse text, p_resultat text) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_four uuid := public.fournisseur_lu_facture(p_facture_id); v_l record;
begin
  if v_four is null or not public.geste_d_une_personne() then return; end if;
  perform set_config('app.categories_porte', 'geste', true);
  if p_niveau = 'facture' and p_reponse = 'a_choisir' then
    -- La facture est vidée : les lignes qui n'ont plus de catégorie ne comptent plus. Une ligne ou un bon qui garde la sienne reste compté.
    for v_l in
      with a as materialized (select x.ligne_id from public.v_affectation_lignes x where x.facture_id = p_facture_id and x.rangee = 'ligne' and x.categorie is not null)
      select distinct v.lien_id, v.ligne_id from public.carnet_categories_verdicts v join public.carnet_categories n on n.id = v.lien_id and n.archive_le is null and n.mode_ia <> 'sans_ia'
       where v.facture_id = p_facture_id and not exists (select 1 from a where a.ligne_id = v.ligne_id)
    loop
      perform public.carnet_categories_noter(v_l.lien_id, p_facture_id, v_l.ligne_id, 'aucun');
    end loop;
  else
    -- Les lignes de l'endroit qui n'ont plus de catégorie (« Comme au-dessus » sans rien au-dessus) ne comptent plus.
    for v_l in
      with a as materialized (select distinct x.ligne_id, x."position" from public.v_affectation_lignes x where x.facture_id = p_facture_id and x.rangee = 'ligne' and x.categorie is null),
      b as materialized (select btrim(y.numero) as numero, y.premiere_ligne, y.derniere_ligne, y.rang from public.bons_de_facture(p_facture_id) y where p_niveau = 'bon')
      select distinct v.lien_id, v.ligne_id
        from a join public.lignes_facture_detail d on d.id = a.ligne_id
        join public.carnet_categories_verdicts v on v.facture_id = p_facture_id and v.ligne_id = a.ligne_id
        join public.carnet_categories n on n.id = v.lien_id and n.archive_le is null and n.mode_ia <> 'sans_ia'
       where case p_niveau when 'ligne' then a.ligne_id = p_ligne_id
               when 'bon' then not d.ajoutee_a_la_main and (select b.numero from b where a."position" between b.premiere_ligne and b.derniere_ligne order by b.rang limit 1) = p_bon_numero
               else false end
    loop
      perform public.carnet_categories_noter(v_l.lien_id, p_facture_id, v_l.ligne_id, 'aucun');
    end loop;
    -- Dans l'ordre des articles : deux personnes sur deux factures prennent les mêmes verrous dans le même ordre.
    for v_l in
      with a as materialized (
        select distinct on (x.ligne_id) x.ligne_id, x."position", x.categorie, x.categorie_vient_de from public.v_affectation_lignes x
         where x.facture_id = p_facture_id and x.rangee = 'ligne' and x.categorie is not null and x.categorie_utile order by x.ligne_id),
      b as materialized (select btrim(y.numero) as numero, y.premiere_ligne, y.derniere_ligne, y.rang from public.bons_de_facture(p_facture_id) y where p_niveau = 'bon')
      select a.ligne_id, a.categorie, a.categorie_vient_de
        from a join public.lignes_facture_detail d on d.id = a.ligne_id
       where case p_niveau
               when 'ligne' then a.ligne_id = p_ligne_id
               when 'facture' then a.categorie_vient_de = 'facture'
               else a.categorie_vient_de <> 'ligne' and not d.ajoutee_a_la_main
                    and (select b.numero from b where a."position" between b.premiere_ligne and b.derniere_ligne order by b.rang limit 1) = p_bon_numero end
       order by public.cle_article_lu(v_four, d.reference_fournisseur, d.designation), a."position"
    loop
      -- « Comme au-dessus » ne retient que ce qu'une PERSONNE a choisi au-dessus (jamais une catégorie posée par un automatique).
      continue when p_reponse = 'comme_au_dessus' and v_l.categorie_vient_de in ('bon', 'facture') and not coalesce((
        select public.est_personne_valide(s.cree_par) from public.affectations_achats s
         where s.facture_id = p_facture_id and s.question = 'quoi' and s.niveau = v_l.categorie_vient_de and s.reponse = 'categorie' and (s.niveau = 'facture' or v_l.ligne_id = any (s.lignes_du_bon))
         order by s.ordre desc limit 1), false);
      perform public.carnet_categories_retenir(v_four, p_facture_id, v_l.ligne_id, v_l.categorie, p_niveau = 'ligne');
    end loop;
  end if;
  perform set_config('app.categories_porte', '', true);
exception when others then
  perform set_config('app.categories_porte', '', true);
  raise;
end $$;

-- ------------------------------------------------------------------ 4. affecter_facture : le corps de 100, MOT POUR MOT (un test le compare) ; seuls ajouts, les lignes marquées « -- 190 »
create or replace function public.affecter_facture(p_facture_id uuid, p_question text, p_niveau text, p_bon_numero text, p_ligne_id uuid, p_ligne_position integer,
  p_reponse text, p_chantier_id uuid, p_categorie text, p_parts jsonb, p_ordre_vu bigint, p_chantier_id_vu uuid, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := btrim(coalesce(p_qui, ''));
  v_par_ou text := public.par_ou_courant();
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_bon text := nullif(btrim(coalesce(p_bon_numero, '')), '');
  v_i record; v_statut text; v_cur record; v_quantite numeric; v_parts jsonb := null; v_part jsonb; v_somme numeric := 0; v_cles text[] := '{}'; v_cle text;
  v_ch uuid; v_ch_statut public.statut_chantier; v_ch_archive boolean; v_dessus jsonb; v_propre boolean; v_ecrit text; v_ordre bigint; v_id uuid;
  v_chantiers uuid[] := '{}'; v_lignes uuid[] := null;
begin
  -- Qui et par où : une personne, par l'écran ou son assistant ; jamais n8n ni un robot.
  if v_robot or coalesce(v_par_ou, '') not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt') then
    raise exception 'Une facture s''affecte par l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if not public.est_personne_valide(v_qui) or v_qui is distinct from public.utilisateur_courant() then
    raise exception 'Une facture est affectée par une personne (son adresse e-mail est obligatoire)' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  perform public.espace_obligatoire();
  perform 1 from public.factures_identite where id = p_facture_id for update;
  select i.id, i.chantier_id, i.archive_le into v_i from public.factures_identite i where i.id = p_facture_id;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  v_statut := public.statut_de_facture(p_facture_id)::text;
  if v_statut = 'refusee' then
    raise exception 'Cette facture est refusée : on ne l''affecte pas' using errcode = 'P0001', detail = 'facture_refusee';
  end if;
  if v_i.archive_le is not null then
    raise exception 'La facture est archivée, sors-la d''abord des archives' using errcode = 'P0001', detail = 'facture_archivee';
  end if;

  -- La forme de la demande (listes fermées et règles de la table). Le partage se pose sur une LIGNE seulement (celui de toute la facture n'existe pas encore).
  if p_question is null or p_question not in ('ou', 'quoi') or p_niveau is null or p_niveau not in ('facture', 'bon', 'ligne') or p_reponse is null
     or (p_question = 'quoi' and p_reponse not in ('categorie', 'comme_au_dessus', 'a_choisir'))
     or (p_question = 'ou' and p_reponse not in ('chantier', 'stock', 'aucun', 'partage', 'comme_au_dessus', 'a_choisir'))
     or (p_niveau = 'facture' and p_reponse = 'comme_au_dessus') or (p_niveau <> 'facture' and p_reponse = 'a_choisir') or (p_niveau <> 'ligne' and p_reponse = 'partage')
     or (p_niveau = 'facture' and (v_bon is not null or p_ligne_id is not null)) or (p_niveau = 'bon' and (v_bon is null or p_ligne_id is not null))
     or (p_niveau = 'ligne' and (p_ligne_id is null or v_bon is not null)) or char_length(coalesce(v_bon, '')) > 80
     or (p_reponse <> 'chantier' and p_chantier_id is not null) or (p_reponse = 'chantier' and p_chantier_id is null)
     or (p_reponse <> 'categorie' and p_categorie is not null) or (p_reponse = 'categorie' and p_categorie is null)
     or (p_reponse <> 'partage' and p_parts is not null) or (p_reponse = 'partage' and p_parts is null) then
    raise exception 'Cette réponse n''est pas permise à cet endroit' using errcode = 'P0001', detail = 'reponse_interdite';
  end if;

  -- La réponse courante de cet endroit (lue AVANT de vérifier qu'il existe : une réponse orpheline se remet sur « Comme au-dessus »).
  select a.ordre, a.reponse, a.chantier_id, a.categorie, a.parts, a.lignes_du_bon into v_cur from public.affectations_achats a
   where a.facture_id = p_facture_id and a.question = p_question and a.niveau = p_niveau
     and a.bon_numero is not distinct from v_bon and a.ligne_id is not distinct from (case when p_niveau = 'ligne' then p_ligne_id end)
   order by a.ordre desc limit 1;

  -- L'endroit existe encore. Un bon : les lignes en cours qu'il couvre maintenant (rangées avec la réponse). Exception : « Comme au-dessus » sur un endroit qui a une
  -- réponse courante passe même s'il n'existe plus (réponse orpheline, visible dans v_affectation_endroits) ; un bon garde alors les lignes de sa réponse courante.
  if p_niveau = 'bon' and p_reponse = 'comme_au_dessus' and v_cur.ordre is not null then
    v_lignes := v_cur.lignes_du_bon;
  elsif p_niveau = 'bon' then
    select array_agg(l.id order by l."position") into v_lignes
      from public.lignes_facture_detail l
     where l.facture_id = p_facture_id and not l.ajoutee_a_la_main
       and (select b.numero from public.bons_de_facture(p_facture_id) b where l."position" between b.premiere_ligne and b.derniere_ligne order by b.rang limit 1) = v_bon;
    if v_lignes is null then
      raise exception 'Ce bon de livraison n''est pas sur cette facture' using errcode = 'P0001', detail = 'bon_inconnu';
    end if;
  end if;
  if p_niveau = 'ligne' then
    select l.quantite into v_quantite from public.lignes_facture_detail l where l.id = p_ligne_id and l.facture_id = p_facture_id;
    if not found and not (p_reponse = 'comme_au_dessus' and v_cur.ordre is not null) then
      raise exception 'Cette ligne n''existe plus : recharge la page' using errcode = 'P0001', detail = 'ligne_inconnue';
    end if;
  end if;

  -- « A changé » : la dernière réponse de cet endroit n'est plus celle que l'appelant a lue ; ou le cadre « Chantier » a changé (toute la facture, « Où »).
  if v_cur.ordre is distinct from p_ordre_vu or (p_niveau = 'facture' and p_question = 'ou' and v_i.chantier_id is distinct from p_chantier_id_vu) then
    raise exception 'Cette facture vient de changer : recharge la page' using errcode = 'P0001', detail = 'a_change';
  end if;

  -- La catégorie.
  if p_reponse = 'categorie' and not (p_categorie = any (public.liste_categories_affectation())) then
    raise exception 'Cette catégorie n''existe pas' using errcode = 'P0001', detail = 'categorie_inconnue';
  end if;

  -- Le partage d'une ligne : forme, parts, somme ; normalisé ({ou, chantier_id, quantite}, nombres en numeric : 3 = 3.0).
  if p_reponse = 'partage' then
    if v_quantite is null or v_quantite <= 0 then
      raise exception 'Cette ligne n''a pas de quantité : elle ne peut pas se partager' using errcode = 'P0001', detail = 'ligne_sans_quantite';
    end if;
    if jsonb_typeof(p_parts) <> 'array' or jsonb_array_length(p_parts) > 20 then
      raise exception 'Cette réponse n''est pas permise à cet endroit' using errcode = 'P0001', detail = 'reponse_interdite';
    end if;
    if jsonb_array_length(p_parts) < 2 then
      raise exception 'Le partage doit compter au moins 2 parts' using errcode = 'P0001', detail = 'partage_incomplet';
    end if;
    v_parts := '[]'::jsonb;
    for v_part in select e.v from jsonb_array_elements(p_parts) e(v) loop
      if jsonb_typeof(v_part) <> 'object' or coalesce(v_part ->> 'ou', '') not in ('chantier', 'stock', 'aucun')
         or ((v_part ->> 'ou') = 'chantier') <> (nullif(v_part ->> 'chantier_id', '') is not null)
         or (nullif(v_part ->> 'chantier_id', '') is not null and (v_part ->> 'chantier_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
         or exists (select 1 from jsonb_object_keys(v_part) k where k not in ('ou', 'chantier_id', 'quantite')) then
        raise exception 'Cette réponse n''est pas permise à cet endroit' using errcode = 'P0001', detail = 'reponse_interdite';
      end if;
      if jsonb_typeof(v_part -> 'quantite') is distinct from 'number' or (v_part ->> 'quantite')::numeric <= 0 then
        raise exception 'Chaque part doit être plus grande que 0' using errcode = 'P0001', detail = 'partage_incomplet';
      end if;
      -- Une même destination (le même chantier, ou Stock, ou Aucun chantier) n'a qu'une part.
      v_cle := (v_part ->> 'ou') || ':' || coalesce(lower(v_part ->> 'chantier_id'), '');
      if v_cle = any (v_cles) then
        raise exception 'Le même chantier ne peut pas avoir deux parts' using errcode = 'P0001', detail = 'part_en_double';
      end if;
      v_cles := v_cles || v_cle;
      v_somme := v_somme + (v_part ->> 'quantite')::numeric;
      if (v_part ->> 'ou') = 'chantier' then v_chantiers := v_chantiers || (v_part ->> 'chantier_id')::uuid; end if;
      v_parts := v_parts || jsonb_build_array(jsonb_build_object('ou', v_part ->> 'ou', 'chantier_id', nullif(v_part ->> 'chantier_id', '')::uuid,
                                                                 'quantite', (v_part ->> 'quantite')::numeric));
    end loop;
    if abs(v_somme - v_quantite) > 0.001 then
      raise exception 'Le partage doit faire le total exact' using errcode = 'P0001', detail = 'partage_incomplet';
    end if;
  end if;
  if p_reponse = 'chantier' then v_chantiers := array[p_chantier_id]; end if;

  -- Les chantiers (même règle et mêmes codes que relier_facture_chantier, 005), pour la réponse et pour chaque part.
  foreach v_ch in array v_chantiers loop
    select c.statut, c.archive into v_ch_statut, v_ch_archive from public.chantiers c where c.id = v_ch for share;
    if not found then
      raise exception 'Ce chantier n''existe pas' using errcode = 'P0001', detail = 'chantier_introuvable';
    end if;
    if v_ch_statut = 'termine' then
      raise exception 'Le chantier est terminé' using errcode = 'P0001', detail = 'chantier_termine';
    elsif v_ch_statut = 'suspendu' then
      raise exception 'Le chantier est suspendu' using errcode = 'P0001', detail = 'chantier_suspendu';
    end if;
    if v_ch_archive then
      raise exception 'Le chantier est archivé' using errcode = 'P0001', detail = 'chantier_archive';
    end if;
  end loop;

  -- Déjà posé : la même réponse que la courante (parts comparées normalisées ; pour un bon, les mêmes lignes couvertes), ou « Comme au-dessus » sur un endroit qui suit
  -- déjà le dessus. Rien n'est écrit.
  v_propre := v_cur.ordre is not null and v_cur.reponse <> 'comme_au_dessus';
  if (v_cur.ordre is not null and v_cur.reponse = p_reponse and v_cur.chantier_id is not distinct from p_chantier_id and v_cur.categorie is not distinct from p_categorie
      and v_cur.parts is not distinct from v_parts and v_cur.lignes_du_bon is not distinct from v_lignes)
     or (p_reponse = 'comme_au_dessus' and not v_propre and (v_cur.ordre is null or v_cur.lignes_du_bon is not distinct from v_lignes)) then
    if p_question = 'quoi' then   -- 190
      begin perform public.retenir_categorie_du_geste(p_facture_id, p_niveau, v_bon, p_ligne_id, p_reponse, 'deja_pose');   -- 190
      exception when serialization_failure or deadlock_detected or lock_not_available or query_canceled then raise;   -- 190
        when others then raise warning 'Mémoire des catégories : ce choix est enregistré, il n''a pas été retenu (%)', sqlstate;   -- 190
      end;   -- 190
    end if;   -- 190
    return jsonb_build_object('resultat', 'deja_pose', 'ordre', v_cur.ordre, 'reponse', coalesce(v_cur.reponse, p_reponse));
  end if;
  -- « Même valeur qu'au-dessus = pas d'exception » (bon et ligne) : sans réponse propre, rien n'est écrit ; avec une réponse propre, on écrit « Comme au-dessus ».
  v_ecrit := p_reponse;
  if p_niveau <> 'facture' and p_reponse not in ('comme_au_dessus', 'partage') then
    v_dessus := public.affectation_au_dessus(p_facture_id, p_question, p_niveau, p_ligne_id);
    if v_dessus ->> 'reponse' = p_reponse and (v_dessus ->> 'chantier_id')::uuid is not distinct from p_chantier_id and (v_dessus ->> 'categorie') is not distinct from p_categorie then
      if not v_propre then
        if p_question = 'quoi' then   -- 190
          begin perform public.retenir_categorie_du_geste(p_facture_id, p_niveau, v_bon, p_ligne_id, p_reponse, 'comme_au_dessus');   -- 190
          exception when serialization_failure or deadlock_detected or lock_not_available or query_canceled then raise;   -- 190
            when others then raise warning 'Mémoire des catégories : ce choix est enregistré, il n''a pas été retenu (%)', sqlstate;   -- 190
          end;   -- 190
        end if;   -- 190
        return jsonb_build_object('resultat', 'comme_au_dessus', 'ordre', v_cur.ordre, 'reponse', coalesce(v_cur.reponse, 'comme_au_dessus'));
      end if;
      v_ecrit := 'comme_au_dessus';
    end if;
  end if;

  begin
    perform set_config('app.affectation_fonction', '1', true);
    insert into public.affectations_achats (facture_id, question, niveau, bon_numero, ligne_id, ligne_position, lignes_du_bon, reponse, chantier_id, categorie, parts, origine)
    values (p_facture_id, p_question, p_niveau, v_bon, case when p_niveau = 'ligne' then p_ligne_id end, case when p_niveau = 'ligne' then p_ligne_position end, v_lignes,
            v_ecrit, case when v_ecrit = 'chantier' then p_chantier_id end, case when v_ecrit = 'categorie' then p_categorie end,
            case when v_ecrit = 'partage' then v_parts end, 'personne')
    returning id, ordre into v_id, v_ordre;
    perform set_config('app.affectation_fonction', '', true);
  exception when others then
    perform set_config('app.affectation_fonction', '', true);
    raise;
  end;
  -- Journal lisible, UNE ligne par geste, rangée sur la FACTURE (table « factures », la fiche : c'est elle qu'on relit) ; action « modification » (la liste fermée des
  -- actions de 009 n'a pas de mot « affectation »). Le socle note en plus la ligne ajoutée dans affectations_achats (zz_socle_journal).
  perform public.journaliser_modification('factures', p_facture_id, 'modification', v_qui, p_qui_id,
    jsonb_build_object('question', p_question, 'niveau', p_niveau, 'bon_numero', v_bon, 'ligne_id', case when p_niveau = 'ligne' then p_ligne_id end,
                       'reponse', v_cur.reponse, 'chantier_id', v_cur.chantier_id, 'categorie', v_cur.categorie, 'parts', v_cur.parts),
    jsonb_build_object('question', p_question, 'niveau', p_niveau, 'bon_numero', v_bon, 'ligne_id', case when p_niveau = 'ligne' then p_ligne_id end,
                       'reponse', v_ecrit, 'chantier_id', case when v_ecrit = 'chantier' then p_chantier_id end, 'categorie', case when v_ecrit = 'categorie' then p_categorie end,
                       'parts', case when v_ecrit = 'partage' then v_parts end, 'id', v_id));
  if p_question = 'quoi' then   -- 190
    begin perform public.retenir_categorie_du_geste(p_facture_id, p_niveau, v_bon, p_ligne_id, p_reponse, 'ecrit');   -- 190
    exception when serialization_failure or deadlock_detected or lock_not_available or query_canceled then raise;   -- 190
      when others then raise warning 'Mémoire des catégories : ce choix est enregistré, il n''a pas été retenu (%)', sqlstate;   -- 190
    end;   -- 190
  end if;   -- 190
  return jsonb_build_object('resultat', 'ecrit', 'ordre', v_ordre, 'reponse', v_ecrit);
end $$;

-- ------------------------------------------------------------------ 5. L'étoile et « Supprimer » : une personne, par l'écran seulement
create or replace function public.regler_mode_categorie(p_id uuid, p_mode text, p_mode_vu text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_mode text;
begin
  if not public.geste_d_une_personne() or public.par_ou_courant() is distinct from 'ecran' then raise exception 'Ce réglage se change à l''écran, par une personne' using errcode = 'P0001', detail = 'voie_refusee'; end if;
  if p_mode is null or p_mode not in ('auto', 'manuel', 'sans_ia') then raise exception 'Réglage inconnu' using errcode = 'P0001', detail = 'mode_invalide'; end if;
  select n.mode_ia into v_mode from public.carnet_categories n where n.id = p_id and n.archive_le is null for update;
  if not found then raise exception 'Lien introuvable' using errcode = 'P0001', detail = 'nom_introuvable'; end if;
  if v_mode is distinct from p_mode_vu then raise exception 'Ce réglage vient de changer' using errcode = 'P0001', detail = 'a_change'; end if;
  if v_mode <> p_mode or p_mode = 'manuel' then
    perform set_config('app.categories_porte', 'reglage', true);
    update public.carnet_categories set mode_ia = p_mode, auto_depuis = case when p_mode = 'auto' then now() end,
           suite_depuis = case when p_mode = 'manuel' then coalesce((select max(v.ordre) from public.carnet_categories_verdicts v where v.lien_id = p_id), 0) else suite_depuis end
     where id = p_id;
    perform set_config('app.categories_porte', '', true);
  end if;
  return p_id;
end $$;

-- Le lien est archivé : les factures déjà rangées ne changent pas, et le prochain choix en fera naître un neuf.
create or replace function public.supprimer_lien_categorie(p_id uuid) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
begin
  if not public.geste_d_une_personne() or public.par_ou_courant() is distinct from 'ecran' then raise exception 'Un lien se supprime dans les Réglages, par une personne' using errcode = 'P0001', detail = 'voie_refusee'; end if;
  perform 1 from public.carnet_categories n where n.id = p_id and n.archive_le is null for update;
  if not found then raise exception 'Lien introuvable' using errcode = 'P0001', detail = 'nom_introuvable'; end if;
  perform set_config('app.categories_porte', 'reglage', true);
  update public.carnet_categories set archive_le = now(), archive_par = public.utilisateur_courant() where id = p_id;
  perform set_config('app.categories_porte', '', true);
  return p_id;
end $$;

-- ------------------------------------------------------------------ 6. Les droits (à CHAQUE passage). n8n et les robots : aucun.
revoke all on public.carnet_categories, public.carnet_categories_verdicts, public.v_categories_facture, public.v_carnet_categories from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_categories_facture, public.v_carnet_categories to porte;
grant select, insert on public.carnet_categories, public.carnet_categories_verdicts to porte;
grant update (mode_ia, suite_depuis, auto_depuis, archive_le, archive_par) on public.carnet_categories to porte;
do $$
declare f text;
begin
  execute 'grant usage on sequence ' || pg_get_serial_sequence('public.carnet_categories_verdicts', 'ordre') || ' to porte';
  foreach f in array array['cle_article_lu(uuid, text, text)', 'validations_de_suite_categorie(uuid)', 'carnet_categories_garde()', 'categories_de_facture(uuid)', 'carnet_categories_noter(uuid, uuid, uuid, text)',
                           'carnet_categories_retenir(uuid, uuid, uuid, text, boolean)', 'retenir_categorie_du_geste(uuid, text, text, uuid, text, text)', 'regler_mode_categorie(uuid, text, text)',
                           'supprimer_lien_categorie(uuid)', 'affecter_facture(uuid, text, text, text, uuid, integer, text, uuid, text, jsonb, bigint, uuid, text, uuid)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 7. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('carnet_categories', 'source', null, null, false, 'La mémoire des catégories : chez un fournisseur, un article désigne une catégorie. Apprise des choix des personnes ; le dernier choix remplace le lien.',
   'Un seul lien en vigueur par fournisseur et par article (index carnet_categories_en_vigueur) ; les anciens liens archivés portent la même clé.'),
  ('carnet_categories_verdicts', 'source', null, null, false, 'Ce qu''une personne a fait de l''habitude d''un article, ligne par ligne. Écrit tout seul au moment du choix.',
   'Un historique en ajout seul : plusieurs lignes par endroit (la dernière fait foi), donc pas de clé unique.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_liste_tables_journal();
do $$ declare t text; begin
  foreach t in array array['carnet_categories', 'carnet_categories_verdicts'] loop
    perform public.poser_listes_socle(t); perform public.poser_par_ou(t); perform public.poser_id_fige(t);
  end loop;
end $$;
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Ces lignes s''écrivent toutes seules quand une personne choisit une catégorie sur la fiche d''une facture.'
 where objet in ('carnet_categories', 'carnet_categories_verdicts') and espace_id = public.espace_courant();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select x.o, x.c, 'saisi', 'non', x.p, true
  from (select 'carnet_categories' as o, unnest(array['fournisseur_id', 'cle', 'code', 'designation', 'categorie', 'archive_le']) as c, 'Un lien ne se modifie pas : choisis une autre catégorie sur une facture, elle prendra sa place.' as p
        union all select 'carnet_categories', unnest(array['mode_ia', 'suite_depuis', 'auto_depuis']), 'L''étoile d''un lien se change sur la fiche d''une facture ou dans les Réglages.'
        union all select 'carnet_categories_verdicts', unnest(array['lien_id', 'facture_id', 'ligne_id', 'verdict', 'archive_le']), 'Écrit tout seul au moment du choix : il ne se modifie pas.') x
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
