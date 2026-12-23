-- 158 : UNE ÉCRITURE DE CHANTIER RETENUE VAUT POUR SON FOURNISSEUR (L10, 22/12/2026 ; suite de 136 ; écran : Réglages › Achats › « Noms de chantiers lus »).
-- PLAN : PAS ENCORE INSTALLÉE. À installer APRÈS 136 et 104, AVANT la mise en ligne du code (l'ancien code marche avec elle ; le nouveau se replie seul sans elle) : sauvegarde,
-- scripts/158-comptage.sql avant, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), comptage après. Rejouable. Aucune fonction « security definer ».
--
-- POURQUOI : la même écriture (« Villa des Pins ») peut désigner le chantier X chez le Fournisseur A et le chantier Y chez le Fournisseur B. Avec 136, la première retenue valait pour tous.
--
-- CE QUE FAIT CE FICHIER :
--   1. noms_chantiers_lus.fournisseur_id, et une seule écriture EN VIGUEUR par (espace, fournisseur, clé). Vide : seulement une écriture d'avant 158 dont le fournisseur ne se retrouve pas.
--   2. Le cadenas : une écriture ne naît plus sans fournisseur ; il est figé (sauf de vide à rempli : le rattrapage du point 6 ; `porte` n'a pas le droit de modifier cette colonne).
--   3. proposition_chantier_lu(texte, fournisseur) : le nom exact d'un chantier (pour tous, inchangé) et l'écriture en vigueur DE CE FOURNISSEUR. L'ancienne à un argument l'appelle avec
--      un fournisseur vide (aucune seconde règle). v_chantiers_lus_bons : mêmes colonnes, elle passe le fournisseur de la facture.
--   4. La mémoire : « déjà connue » se juge chez ce fournisseur. Facture sans fournisseur trouvé : rien n'est retenu, l'affectation réussit.
--   5. v_noms_chantiers_lus_fournisseurs : la table des Réglages, avec le fournisseur et « Proposé » compté chez lui.
--   6. Le rattrapage des écritures déjà retenues : leur fournisseur se RETROUVE (l'affectation née dans la même transaction), il ne se devine pas. Aucune ligne supprimée ni archivée.
--   Le fournisseur d'une facture = fournisseur_facture_ia (104) : agence, sinon fiche, sinon SIREN lu. Jamais le nom lu.
--
-- POURQUOI LE MÊME NOM D'INDEX (noms_chantiers_lus_une_par_cle) : 136 rejouée fait « create unique index if not exists » : sous un autre nom, elle recréerait l'index sans fournisseur, et
-- échouerait dès que deux fournisseurs ont la même écriture.
-- POURQUOI PAS de colonne de plus dans v_noms_chantiers_lus : un rejeu de 136 échouerait (« cannot drop columns from view », leçon de 107 et 131). Elle reste, pour le repli de l'écran.
--
-- EN-TÊTE DE MISE EN SERVICE :
--   (1) APRÈS TOUT REJEU DE 136, REJOUER 158 DANS LA MÊME TRANSACTION. Sinon la mémoire de 136 tombe en erreur (son « on conflict (espace_id, cle) » ne trouve plus son index) et choisir
--       le chantier d'un bon serait REFUSÉ. Donc, après un rejeu de 007 (droits) : 136 puis 158.
--   (2) Retour arrière : scripts/158-revenir.sql. Pour retirer aussi 136 : 158-revenir.sql PUIS 136-revenir.sql.
--   (3) À MESURER sur le volume réel avant d'installer : la durée de v_noms_chantiers_lus_fournisseurs (page des Réglages seulement) et de v_chantiers_lus_bons pour une facture.
-- COMPTAGES (à remplir à l'installation) : écritures sans fournisseur trouvées = ___ ; reliées = ___ ; non reliées = ___ ; bons qui perdent leur proposition = ___.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.noms_chantiers_lus') is null or to_regclass('public.v_noms_chantiers_lus') is null or to_regprocedure('public.bons_chantiers_lus(uuid)') is null
     or to_regprocedure('public.proposition_chantier_lu(text)') is null or to_regprocedure('public.fournisseur_facture_ia(uuid)') is null then
    raise exception '158 demande les migrations 136 et 104';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le fournisseur d'une écriture retenue
alter table public.noms_chantiers_lus add column if not exists fournisseur_id uuid;
alter table public.noms_chantiers_lus drop constraint if exists noms_chantiers_lus_fournisseur_fk;
alter table public.noms_chantiers_lus add constraint noms_chantiers_lus_fournisseur_fk foreign key (espace_id, fournisseur_id) references public.fournisseurs (espace_id, id);
comment on column public.noms_chantiers_lus.fournisseur_id is 'Le fournisseur chez qui l''écriture a été lue : elle n''est proposée que sur ses factures. Vide : une écriture d''avant la migration 158 dont le fournisseur n''a pas été retrouvé (plus proposée).';
-- « nulls not distinct » : une seule écriture en vigueur sans fournisseur par clé, comme avant (utile après le retour arrière, où la mémoire peut en créer).
drop index if exists public.noms_chantiers_lus_une_par_cle;
create unique index noms_chantiers_lus_une_par_cle on public.noms_chantiers_lus (espace_id, fournisseur_id, cle) nulls not distinct where archive_le is null;
create index if not exists noms_chantiers_lus_fournisseur_idx on public.noms_chantiers_lus (espace_id, fournisseur_id);

-- ------------------------------------------------------------------ 2. Le cadenas (corps de 136 ; ajouts marqués « 158 »)
create or replace function public.noms_chantiers_lus_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_porte boolean := coalesce(current_setting('app.noms_chantiers_lus_porte', true), '') = '1' and not v_robot;
begin
  if not v_porte then
    raise exception 'Une écriture de chantier se retient en choisissant le chantier d''un bon de livraison, et se supprime dans les Réglages' using errcode = 'P0001', detail = 'nom_par_bouton';
  end if;
  if tg_op = 'INSERT' then
    new.cle := public.norme_nom_chantier(new.ecrit);
    if new.cle is null or public.nom_chantier_est_depot(new.cle) then
      raise exception '« Dépôt » ou un texte vide ne se retient pas' using errcode = 'P0001', detail = 'nom_depot';
    end if;
    if new.fournisseur_id is null then   -- 158
      raise exception 'Une écriture se retient pour un fournisseur : celui de la facture n''est pas reconnu' using errcode = 'P0001', detail = 'fournisseur_inconnu';
    end if;
    return new;
  end if;
  if new.ecrit is distinct from old.ecrit or new.cle is distinct from old.cle or new.chantier_id is distinct from old.chantier_id
     or (old.fournisseur_id is not null and new.fournisseur_id is distinct from old.fournisseur_id)   -- 158 : figé, sauf de vide à rempli (rattrapage)
     or (old.archive_le is not null and new.archive_le is distinct from old.archive_le) then
    raise exception 'Une écriture retenue ne se modifie pas : supprime-la, elle sera réapprise' using errcode = 'P0001', detail = 'cle_metier_figee';
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ 3. La proposition, pour UN fournisseur
-- Toujours UNE ligne, mêmes colonnes et mêmes raisons que 136 (depot | inconnu | ambigu | ferme). Fournisseur vide : le nom exact d'un chantier seulement.
create or replace function public.proposition_chantier_lu(p_texte text, p_fournisseur_id uuid)
returns table(cle text, chantier_id uuid, source text, raison text)
language sql   -- volatile (défaut), comme 136 : une fonction qui lit des tables n'est pas « stable »
set search_path = public, pg_temp as $$
  with c as (select public.norme_nom_chantier(p_texte) as cle),
  candidats as (
    select ch.id, 'nom'::text as source, (ch.statut::text not in ('en_preparation', 'en_cours')) as ferme
      from c join public.chantiers ch on public.norme_nom_chantier(ch.nom) = c.cle
     where c.cle is not null and not public.nom_chantier_est_depot(c.cle) and not ch.archive
    union all
    select ch.id, 'ecriture'::text, (ch.archive or ch.statut::text not in ('en_preparation', 'en_cours'))
      from c join public.noms_chantiers_lus n on n.cle = c.cle and n.archive_le is null and n.fournisseur_id = p_fournisseur_id
      join public.chantiers ch on ch.id = n.chantier_id
     where c.cle is not null and not public.nom_chantier_est_depot(c.cle)
  ), bilan as (
    select count(distinct k.id) as nb, min(k.id::text)::uuid as id, bool_or(k.ferme) as ferme from candidats k
  )
  select c.cle,
         case when b.nb = 1 and not b.ferme then b.id end,
         case when b.nb = 1 and not b.ferme then case when exists (select 1 from candidats k where k.source = 'nom') then 'nom' else 'ecriture' end end,
         case when c.cle is null or public.nom_chantier_est_depot(c.cle) then 'depot'
              when b.nb = 0 then 'inconnu' when b.nb > 1 then 'ambigu' when b.ferme then 'ferme' end
    from c cross join bilan b
$$;
create or replace function public.proposition_chantier_lu(p_texte text)
returns table(cle text, chantier_id uuid, source text, raison text)
language sql
set search_path = public, pg_temp as $$
  select p.cle, p.chantier_id, p.source, p.raison from public.proposition_chantier_lu(p_texte, null::uuid) p
$$;

-- Mêmes colonnes, même ordre que 136. « offset 0 » : le fournisseur est calculé UNE fois par facture, jamais une fois par bon.
create or replace view public.v_chantiers_lus_bons with (security_invoker = true) as
select i.espace_id, i.id as facture_id, b.numero as bon_numero, b.chantier_lu, p.chantier_id as chantier_propose_id, p.source, p.raison
  from public.factures_identite i
 cross join lateral (select public.fournisseur_facture_ia(i.id) as fournisseur_id offset 0) f
 cross join lateral public.bons_chantiers_lus(i.id) b
 cross join lateral public.proposition_chantier_lu(b.chantier_lu, f.fournisseur_id) p;
comment on view public.v_chantiers_lus_bons is 'Le chantier lu sur chaque bon de livraison d''une facture, et le chantier proposé (nom exact d''un chantier, ou écriture retenue chez le fournisseur de la facture). Rien n''est enregistré : la personne valide.';

-- ------------------------------------------------------------------ 4. La mémoire (corps de 136 ; ajouts marqués « 158 »)
create or replace function public.noms_chantiers_lus_retenir() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_texte text; v_cle text; v_fournisseur uuid;
begin
  select b.chantier_lu into v_texte from public.bons_chantiers_lus(new.facture_id) b where b.numero = new.bon_numero;
  v_cle := public.norme_nom_chantier(v_texte);
  if v_cle is null or public.nom_chantier_est_depot(v_cle) then
    return null;
  end if;
  v_fournisseur := public.fournisseur_facture_ia(new.facture_id);
  if v_fournisseur is null then   -- 158 : fournisseur inconnu : rien n'est retenu, et le choix du chantier réussit
    return null;
  end if;
  -- Déjà connue (le nom d'un chantier, ou une écriture en vigueur DE CE FOURNISSEUR, 158) : le choix vaut pour cette facture seulement.
  if exists (select 1 from public.chantiers ch where not ch.archive and public.norme_nom_chantier(ch.nom) = v_cle)
     or exists (select 1 from public.noms_chantiers_lus n where n.cle = v_cle and n.fournisseur_id = v_fournisseur and n.archive_le is null) then
    return null;
  end if;
  perform set_config('app.noms_chantiers_lus_porte', '1', true);
  insert into public.noms_chantiers_lus (ecrit, cle, chantier_id, fournisseur_id) values (left(v_texte, 200), v_cle, new.chantier_id, v_fournisseur)
    on conflict (espace_id, fournisseur_id, cle) where archive_le is null do nothing;
  perform set_config('app.noms_chantiers_lus_porte', '', true);
  return null;
end $$;

-- ------------------------------------------------------------------ 5. La table des Réglages, fournisseur par fournisseur (les colonnes de v_noms_chantiers_lus, plus le fournisseur)
create or replace view public.v_noms_chantiers_lus_fournisseurs with (security_invoker = true) as
with retenues as (select distinct n0.fournisseur_id, n0.cle from public.noms_chantiers_lus n0 where n0.archive_le is null and n0.fournisseur_id is not null),
portes as (   -- comme 136 : aucune facture lue si aucune écriture n'est retenue ; et seuls les bons des fournisseurs qui en ont une sont lus
  select f.fournisseur_id, k.cle, count(*)::integer as nb
    from public.factures_identite i
   cross join lateral (select public.fournisseur_facture_ia(i.id) as fournisseur_id offset 0) f
   cross join lateral public.bons_chantiers_lus(i.id) b
   cross join lateral (select public.norme_nom_chantier(b.chantier_lu) as cle) k
   where exists (select 1 from retenues) and f.fournisseur_id in (select r.fournisseur_id from retenues r)
     and (f.fournisseur_id, k.cle) in (select r.fournisseur_id, r.cle from retenues r)
   group by 1, 2
)
select n.espace_id, n.id, n.ecrit, n.chantier_id, ch.nom as chantier_nom,
       (ch.archive or ch.statut::text not in ('en_preparation', 'en_cours')) as chantier_ferme,
       n.cree_le as retenu_le, coalesce(p.nb, 0) as nb_proposes, n.fournisseur_id, fo.nom as fournisseur_nom
  from public.noms_chantiers_lus n
  join public.chantiers ch on ch.id = n.chantier_id
  left join public.fournisseurs fo on fo.id = n.fournisseur_id
  left join portes p on p.fournisseur_id = n.fournisseur_id and p.cle = n.cle
 where n.archive_le is null;
comment on view public.v_noms_chantiers_lus_fournisseurs is 'Réglages › Achats › « Noms de chantiers lus » : les écritures retenues en vigueur, leur fournisseur, leur chantier, et le nombre de bons de ce fournisseur qui portent cette écriture.';

-- ------------------------------------------------------------------ 6. Les écritures déjà retenues : leur fournisseur se retrouve par l'affectation née dans la MÊME transaction
-- (même heure de création, même personne, même chantier, et les conditions du déclencheur de 136). Exactement UN fournisseur, connu pour toutes les affectations trouvées : il est posé.
-- Sinon la case reste vide : l'écriture est gardée, visible et supprimable dans les Réglages, plus proposée ; le prochain choix sur un bon la retiendra pour le bon fournisseur.
do $$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), ''); v_n record; v_trouvees integer; v_reliees integer;
begin
  perform set_config('app.noms_chantiers_lus_porte', '1', true);
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    v_trouvees := 0; v_reliees := 0;
    -- « espace_id = v_e » écrit exprès partout : un compte superutilisateur (base d'essai) passe outre la sécurité par ligne et verrait tous les espaces d'un coup.
    for v_n in
      select n.id, n.cle, n.archive_le,
             (select case when count(*) = count(x.f) and count(distinct x.f) = 1 then min(x.f::text)::uuid end
                from (select (select fo.id from public.fournisseurs fo where fo.id = public.fournisseur_facture_ia(a.facture_id) and fo.espace_id = v_e) as f
                        from public.affectations_achats a
                       where a.espace_id = v_e and a.cree_le = n.cree_le and a.cree_par = n.cree_par and a.chantier_id = n.chantier_id
                         and a.question = 'ou' and a.niveau = 'bon' and a.reponse = 'chantier' and a.origine = 'personne' and a.bon_numero is not null) x) as fournisseur_id
        from public.noms_chantiers_lus n
       where n.espace_id = v_e and n.fournisseur_id is null
       order by n.cree_le, n.id
    loop
      v_trouvees := v_trouvees + 1;
      -- Déjà réapprise chez ce fournisseur entre-temps (rejeu) : l'ancienne reste sans fournisseur, la nouvelle fait foi.
      if v_n.fournisseur_id is not null
         and (v_n.archive_le is not null or not exists (select 1 from public.noms_chantiers_lus m where m.espace_id = v_e and m.fournisseur_id = v_n.fournisseur_id and m.cle = v_n.cle and m.archive_le is null)) then
        update public.noms_chantiers_lus set fournisseur_id = v_n.fournisseur_id where id = v_n.id and espace_id = v_e;
        v_reliees := v_reliees + 1;
      end if;
    end loop;
    raise notice '158 : espace %, % écriture(s) sans fournisseur, % reliée(s), % non reliée(s)', v_e, v_trouvees, v_reliees, v_trouvees - v_reliees;
  end loop;
  perform set_config('app.espace_id', v_avant, true);
  perform set_config('app.noms_chantiers_lus_porte', '', true);
end $$;

-- ------------------------------------------------------------------ 7. Les droits (mêmes gestes que 136 : à CHAQUE passage). `porte` ne reçoit AUCUN droit de modifier fournisseur_id.
revoke all on public.v_chantiers_lus_bons, public.v_noms_chantiers_lus_fournisseurs from public, porte, robot_reflets, indicateurs;
grant select on public.v_chantiers_lus_bons, public.v_noms_chantiers_lus_fournisseurs to porte;
do $$
declare f text; r text;
begin
  foreach r in array array['robot_courrier', 'robot_lecture'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.v_chantiers_lus_bons, public.v_noms_chantiers_lus_fournisseurs from %I', r);
    end if;
  end loop;
  foreach f in array array['proposition_chantier_lu(text)', 'proposition_chantier_lu(text, uuid)', 'noms_chantiers_lus_garde()', 'noms_chantiers_lus_retenir()'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    foreach r in array array['robot_courrier', 'robot_lecture'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function public.%s from %I', f, r);
      end if;
    end loop;
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 8. Registre et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
update public.registre_tables
   set explication = 'Les noms de chantiers lus sur les bons de livraison et retenus, fournisseur par fournisseur : une écriture désigne un chantier chez un fournisseur. Retenue toute seule quand une personne choisit le chantier d''un bon ; supprimée (archivée) depuis les Réglages.',
       raison_sans_cle_metier = 'La clé est l''écriture (sans casse, accents ni ponctuation) chez un fournisseur : une seule ligne en vigueur par fournisseur et par écriture ; les lignes supprimées restent, archivées.'
 where nom_table = 'noms_chantiers_lus' and espace_id = public.espace_courant();
select public.remplir_mode_emploi();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
values ('noms_chantiers_lus', 'fournisseur_id', 'saisi', 'non', 'Une écriture retenue ne se modifie pas : supprime-la dans Réglages › Achats › « Noms de chantiers lus », elle sera réapprise.', true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
