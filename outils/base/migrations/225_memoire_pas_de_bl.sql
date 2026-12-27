-- 225 : LA MÉMOIRE DE « AUCUN BL » : « chez ce fournisseur, cet article n'a pas de bon de livraison » (rapprochement des BL, PR 3a, 26/12/2026). Copie de la mémoire des catégories (190).
-- INSTALLÉE le 27/12/2026 dans les deux maisons qui ont Achats (sauvegarde, essai à blanc, une transaction, comptages avant et après : aucune donnée changée, tables neuves vides ; code publié). Installée APRÈS 190 et 222 (garde en tête) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- comptages avant et après (achats_bl_choix, factures_identite, lignes_facture_lues inchangées). Le code marche sans elle. Rejouable.
-- Modifie des données existantes : NON (deux tables neuves, vides). Aucune fonction « security definer ». AUCUN APPEL À UNE IA ; pas de reprise des anciens choix.
--
-- CE QUI S'APPREND : par un déclencheur sur achats_bl_choix (222), donc sans redéfinir aucune fonction de 222. Seul le choix d'une PERSONNE sur une LIGNE compte (jamais l'écart « reste »).
--   1. « Aucun BL » sur une ligne SANS numéro de bon lu : l'habitude de son article naît ; si elle existe, une validation de plus (jamais sur la facture où elle est née).
--      Une ligne qui porte un numéro lu n'apprend rien : « Aucun BL » y veut dire que CE bon n'arrivera pas.
--      Même chose quand le choix précédent de la ligne était un BL (le bon entier mis « Aucun BL » par choisir_bl_bon) : rien n'est appris.
--   2. Un BL choisi sur une ligne de cet article : l'habitude est retirée (le dernier choix gagne). Jamais un numéro de BL retenu.
--   3. Retour au départ : ce qui était compté sur cette ligne ne compte plus.
--   UN CHOIX N'EST JAMAIS REFUSÉ À CAUSE DE LA MÉMOIRE : une erreur inattendue devient un avertissement (les erreurs de verrou et de sérialisation sont rendues telles quelles).
-- CE QUI EST MONTRÉ : habitudes_bl_de_facture : sur une ligne sans numéro lu et sans choix, « propose » (à valider, ne compte pas) ou « premiere_fois ». Rien n'est écrit ni rempli sans clic.
-- La pose sans clic (étoile « auto ») viendra dans une autre migration (PR 3b) : ici le réglage s'enregistre seulement.
-- APRÈS UN REJEU DE 007 : REJOUER 225. Retour arrière : scripts/225-revenir.sql (aucune ligne effacée), AVANT ceux de 222 et de 190.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.achats_bl_choix') is null or to_regclass('public.v_bl_endroits') is null or to_regprocedure('public.cle_article_lu(uuid, text, text)') is null
     or to_regprocedure('public.fournisseur_lu_facture(uuid)') is null or to_regprocedure('public.geste_d_une_personne()') is null then
    raise exception '225 demande les migrations 190 et 222';
  end if;
end $$;
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les deux tables
create table if not exists public.carnet_pas_de_bl (
  id uuid primary key default gen_random_uuid(),
  fournisseur_id uuid not null,
  cle text not null,                                -- cle_article_lu (190) : « c: » et le code, ou « d: » et la désignation
  code text,
  designation text not null,
  mode_ia text not null default 'manuel',
  suite_depuis bigint not null default 0,
  auto_depuis timestamptz
);
select public.poser_socle('carnet_pas_de_bl');
alter table public.carnet_pas_de_bl drop constraint if exists carnet_pas_de_bl_fournisseur_fk;
alter table public.carnet_pas_de_bl add constraint carnet_pas_de_bl_fournisseur_fk foreign key (espace_id, fournisseur_id) references public.fournisseurs (espace_id, id);
select public.poser_contrainte_liste('carnet_pas_de_bl', 'carnet_pas_de_bl_mode_liste', 'mode_ia = any (array[''auto'', ''manuel'', ''sans_ia''])');
select public.poser_contrainte_liste('carnet_pas_de_bl', 'carnet_pas_de_bl_cle_format', 'cle ~ ''^[cd]:.'' and char_length(cle) <= 300');
create unique index if not exists carnet_pas_de_bl_en_vigueur on public.carnet_pas_de_bl (espace_id, fournisseur_id, cle) where archive_le is null;
create index if not exists carnet_pas_de_bl_cle_idx on public.carnet_pas_de_bl (espace_id, fournisseur_id, cle);
comment on table public.carnet_pas_de_bl is 'La mémoire de « Aucun BL » : chez un fournisseur, un article (son code, sinon sa désignation) n''a pas de bon de livraison. Apprise des choix des personnes ; un BL choisi pour l''article la retire.';
comment on column public.carnet_pas_de_bl.mode_ia is 'L''étoile du lien, partagée par tout l''espace : manuel (une personne valide, le départ), auto (à poser sans clic, quand l''automatique existera), sans_ia (rien n''est proposé).';
comment on column public.carnet_pas_de_bl.suite_depuis is 'Les validations d''avant ce numéro d''ordre ne comptent plus dans la suite : une personne a dit « je valide moi-même ».';
comment on column public.carnet_pas_de_bl.auto_depuis is 'Quand l''étoile a été mise en automatique ; vide sinon.';

create table if not exists public.carnet_pas_de_bl_verdicts (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  lien_id uuid not null,
  facture_id uuid not null,
  ligne_id uuid not null,
  verdict text not null                             -- appris | valide | autre | aucun (mêmes mots que 190)
);
select public.poser_socle('carnet_pas_de_bl_verdicts');
alter table public.carnet_pas_de_bl_verdicts drop constraint if exists carnet_pas_de_bl_verdicts_lien_fk;
alter table public.carnet_pas_de_bl_verdicts add constraint carnet_pas_de_bl_verdicts_lien_fk foreign key (espace_id, lien_id) references public.carnet_pas_de_bl (espace_id, id);
alter table public.carnet_pas_de_bl_verdicts drop constraint if exists carnet_pas_de_bl_verdicts_facture_fk;
alter table public.carnet_pas_de_bl_verdicts add constraint carnet_pas_de_bl_verdicts_facture_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
alter table public.carnet_pas_de_bl_verdicts drop constraint if exists carnet_pas_de_bl_verdicts_ligne_fk;
alter table public.carnet_pas_de_bl_verdicts add constraint carnet_pas_de_bl_verdicts_ligne_fk foreign key (espace_id, ligne_id) references public.lignes_facture_lues (espace_id, id);
select public.poser_contrainte_liste('carnet_pas_de_bl_verdicts', 'carnet_pas_de_bl_verdicts_verdict_liste', 'verdict = any (array[''appris'', ''valide'', ''autre'', ''aucun''])');
create index if not exists carnet_pas_de_bl_verdicts_lien_idx on public.carnet_pas_de_bl_verdicts (espace_id, lien_id, facture_id, ligne_id, ordre desc);
drop trigger if exists carnet_pas_de_bl_verdicts_ajout_seul on public.carnet_pas_de_bl_verdicts;
create trigger carnet_pas_de_bl_verdicts_ajout_seul before update on public.carnet_pas_de_bl_verdicts for each row execute function public.ajout_seul();
comment on table public.carnet_pas_de_bl_verdicts is 'Ce qu''une personne a fait de l''habitude « Aucun BL » d''un article, ligne par ligne. Ajout seul : la dernière ligne fait foi. Sert aux validations de suite.';

-- La suite : les FACTURES (pas les lignes) où ce lien a été validé depuis le dernier « autre choix » et depuis le dernier « je valide moi-même ».
create or replace function public.validations_de_suite_pas_de_bl(p_lien_id uuid) returns integer
language sql
set search_path = public, pg_temp as $$
  with d as (select distinct on (v.facture_id, v.ligne_id) v.facture_id, v.verdict, v.ordre from public.carnet_pas_de_bl_verdicts v where v.lien_id = p_lien_id order by v.facture_id, v.ligne_id, v.ordre desc)
  select count(distinct d.facture_id)::integer from d
   where d.verdict = 'valide' and d.ordre > greatest(coalesce((select n.suite_depuis from public.carnet_pas_de_bl n where n.id = p_lien_id), 0),
                                                      coalesce((select max(x.ordre) from d x where x.verdict = 'autre'), 0))
$$;

-- LE CADENAS (comme 190) : par les fonctions de ce fichier seulement, au geste d'une personne. « geste » : un choix « BL » ; « reglage » : l'étoile et « Supprimer », par l'écran seulement.
create or replace function public.carnet_pas_de_bl_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_par text := coalesce(current_setting('app.pas_de_bl_porte', true), '');
  v_libres text[] := array['archive_le', 'archive_par', 'modifie_le', 'modifie_par', 'par_ou'];
begin
  if not public.geste_d_une_personne() or v_par not in ('geste', 'reglage')
     or (v_par = 'reglage' and (tg_op <> 'UPDATE' or tg_table_name <> 'carnet_pas_de_bl' or coalesce(public.par_ou_courant(), '') <> 'ecran')) then
    raise exception '« Aucun BL » se retient quand une personne le choisit sur la fiche d''une facture' using errcode = 'P0001', detail = 'pas_de_bl_par_la_fiche';
  end if;
  if tg_op = 'UPDATE' then
    if v_par = 'reglage' then v_libres := v_libres || array['mode_ia', 'suite_depuis', 'auto_depuis']; end if;
    if tg_table_name <> 'carnet_pas_de_bl' or old.archive_le is not null or (to_jsonb(new) - v_libres) is distinct from (to_jsonb(old) - v_libres) then
      raise exception 'Un lien retenu ne se modifie pas : un autre choix en fait naître un nouveau' using errcode = 'P0001', detail = 'cle_metier_figee';
    end if;
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['carnet_pas_de_bl', 'carnet_pas_de_bl_verdicts'] loop
    execute format('drop trigger if exists ba_%s_garde on public.%I', t, t);
    execute format('create trigger ba_%s_garde before insert or update on public.%I for each row execute function public.carnet_pas_de_bl_garde()', t, t);
  end loop;
end $$;

-- ------------------------------------------------------------------ 2. CE QU'UN CHOIX APPREND
create or replace function public.carnet_pas_de_bl_noter(p_lien_id uuid, p_facture_id uuid, p_ligne_id uuid, p_verdict text) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_dernier text; v_verdict text := p_verdict;
begin
  select v.verdict into v_dernier from public.carnet_pas_de_bl_verdicts v where v.lien_id = p_lien_id and v.facture_id = p_facture_id and v.ligne_id = p_ligne_id order by v.ordre desc limit 1;
  if v_dernier is null and p_verdict = 'aucun' then return; end if;
  -- Un lien né sur cette facture n'y est jamais « validé » : ce serait le même choix compté deux fois.
  if v_verdict = 'valide' and exists (select 1 from public.carnet_pas_de_bl_verdicts v where v.lien_id = p_lien_id and v.facture_id = p_facture_id and v.verdict = 'appris') then v_verdict := 'appris'; end if;
  if v_verdict is not distinct from v_dernier then return; end if;
  insert into public.carnet_pas_de_bl_verdicts (lien_id, facture_id, ligne_id, verdict) values (p_lien_id, p_facture_id, p_ligne_id, v_verdict);
end $$;

create or replace function public.retenir_pas_de_bl(p_facture_id uuid, p_ligne_id uuid, p_choix text) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_four uuid; v_l record; v_lien uuid; v_id uuid;
begin
  if not public.geste_d_une_personne() then return; end if;
  v_four := public.fournisseur_lu_facture(p_facture_id);
  if v_four is null then return; end if;
  select d.reference_fournisseur as code, d.designation, public.cle_article_lu(v_four, d.reference_fournisseur, d.designation) as cle into v_l from public.lignes_facture_detail d where d.id = p_ligne_id;
  if v_l.cle is null then return; end if;
  if p_choix = 'pas_de_bl' and exists (select 1 from public.v_bl_endroits e where e.facture_id = p_facture_id and e.ligne_id = p_ligne_id and e.bon_lu is not null) then return; end if;
  perform set_config('app.pas_de_bl_porte', 'geste', true);
  select n.id into v_lien from public.carnet_pas_de_bl n where n.fournisseur_id = v_four and n.cle = v_l.cle and n.archive_le is null for update;
  if p_choix = 'pas_de_bl' then
    if v_lien is not null then
      perform public.carnet_pas_de_bl_noter(v_lien, p_facture_id, p_ligne_id, 'valide');
    else
      insert into public.carnet_pas_de_bl (fournisseur_id, cle, code, designation)
      values (v_four, v_l.cle, case when v_l.cle like 'c:%' then left(nullif(btrim(v_l.code), ''), 80) end, left(coalesce(nullif(btrim(v_l.designation), ''), btrim(v_l.code)), 300))
        on conflict (espace_id, fournisseur_id, cle) where archive_le is null do nothing returning id into v_id;
      if v_id is not null then perform public.carnet_pas_de_bl_noter(v_id, p_facture_id, p_ligne_id, 'appris'); end if;
    end if;
  elsif v_lien is not null and p_choix = 'bl' then
    perform public.carnet_pas_de_bl_noter(v_lien, p_facture_id, p_ligne_id, 'autre');
    update public.carnet_pas_de_bl set archive_le = now(), archive_par = public.utilisateur_courant() where id = v_lien and mode_ia <> 'sans_ia';
  elsif v_lien is not null then
    perform public.carnet_pas_de_bl_noter(v_lien, p_facture_id, p_ligne_id, 'aucun');
  end if;
  perform set_config('app.pas_de_bl_porte', '', true);
exception when others then
  perform set_config('app.pas_de_bl_porte', '', true);
  raise;
end $$;

create or replace function public.achats_bl_choix_retenir() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  -- « Aucun BL » après un BL choisi (souvent le bon entier qui n'arrivera pas) : ce n'est pas l'article qui n'a pas de bon.
  if new.endroit = 'ligne' and new.pose_par = 'personne' and not (new.choix = 'pas_de_bl' and coalesce((
       select c.choix from public.achats_bl_choix c where c.facture_id = new.facture_id and c.endroit = 'ligne' and c.ligne_id = new.ligne_id and c.ordre < new.ordre order by c.ordre desc limit 1), '') = 'bl') then
    begin
      perform public.retenir_pas_de_bl(new.facture_id, new.ligne_id, new.choix);
    exception when serialization_failure or deadlock_detected or lock_not_available or query_canceled then raise;
      when others then raise warning 'Mémoire de « Aucun BL » : ce choix est enregistré, il n''a pas été retenu (%)', sqlstate;
    end;
  end if;
  return null;
end $$;
drop trigger if exists zz_achats_bl_choix_retenir on public.achats_bl_choix;
create trigger zz_achats_bl_choix_retenir after insert on public.achats_bl_choix for each row execute function public.achats_bl_choix_retenir();

-- ------------------------------------------------------------------ 3. CE QUI EST MONTRÉ
-- Les lignes SANS numéro de bon lu, chez un fournisseur reconnu, avec un article reconnaissable. etat : propose (une habitude, personne n'a choisi) | premiere_fois (aucune habitude) | vide.
create or replace function public.habitudes_bl_de_facture(p_facture_id uuid)
returns table(ligne_id uuid, designation text, etat text, cle text, lien_id uuid, mode_ia text, validations_de_suite integer, auto_depuis timestamptz)
language sql
set search_path = public, pg_temp as $$
  with four as materialized (select public.fournisseur_lu_facture(p_facture_id) as id),
  l as materialized (
    select e.ligne_id, e.choix, d.designation, public.cle_article_lu(f.id, d.reference_fournisseur, d.designation) as cle
      from public.v_bl_endroits e join public.lignes_facture_detail d on d.id = e.ligne_id cross join four f
     where e.facture_id = p_facture_id and e.rangee = 'ligne' and e.bon_lu is null and f.id is not null)
  select l.ligne_id, l.designation,
         case when coalesce(l.choix, 'defaut') <> 'defaut' then null when n.id is null then 'premiere_fois' when n.mode_ia <> 'sans_ia' then 'propose' end,
         l.cle, n.id, n.mode_ia, case when n.id is null then 0 else public.validations_de_suite_pas_de_bl(n.id) end, n.auto_depuis
    from l cross join four f
    left join public.carnet_pas_de_bl n on n.fournisseur_id = f.id and n.cle = l.cle and n.archive_le is null
   where l.cle is not null
$$;
create or replace view public.v_bl_habitudes_facture with (security_invoker = true) as
select i.espace_id, i.id as facture_id, h.ligne_id, h.designation, h.etat, h.cle, h.lien_id, h.mode_ia, h.validations_de_suite, h.auto_depuis
  from public.factures_identite i cross join lateral public.habitudes_bl_de_facture(i.id) h;
comment on view public.v_bl_habitudes_facture is '« Aucun BL » d''après l''habitude, ligne par ligne (les lignes sans numéro de bon lu) : proposé, première fois, avec le lien retenu et son étoile. À lire pour UNE facture.';

-- La mémoire telle que les Réglages la montrent (mêmes comptes que v_carnet_categories, 190).
create or replace view public.v_carnet_pas_de_bl with (security_invoker = true) as
select n.espace_id, n.id, n.fournisseur_id, f.nom as fournisseur_nom, n.code, n.designation, n.mode_ia, public.validations_de_suite_pas_de_bl(n.id) as validations_de_suite,
       (select count(distinct d.facture_id)::integer
          from (select distinct on (v.facture_id, v.ligne_id) v.facture_id, v.verdict from public.carnet_pas_de_bl_verdicts v where v.lien_id = n.id order by v.facture_id, v.ligne_id, v.ordre desc) d
         where d.verdict = 'valide') as valides,
       (select count(distinct v.facture_id)::integer
          from public.carnet_pas_de_bl m join public.carnet_pas_de_bl_verdicts v on v.lien_id = m.id and v.verdict = 'autre'
         where m.fournisseur_id = n.fournisseur_id and m.cle = n.cle) as autres,
       n.cree_le, n.cree_par
  from public.carnet_pas_de_bl n
  join public.fournisseurs f on f.id = n.fournisseur_id
 where n.archive_le is null;
comment on view public.v_carnet_pas_de_bl is 'La mémoire de « Aucun BL » en vigueur : fournisseur, article, étoile, et ce que les personnes en ont fait. Montrée dans les Réglages des achats.';

-- ------------------------------------------------------------------ 4. L'étoile et « Supprimer » : une personne, par l'écran seulement
create or replace function public.regler_mode_pas_de_bl(p_id uuid, p_mode text, p_mode_vu text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_mode text;
begin
  if not public.geste_d_une_personne() or public.par_ou_courant() is distinct from 'ecran' then raise exception 'Ce réglage se change à l''écran, par une personne' using errcode = 'P0001', detail = 'voie_refusee'; end if;
  if p_mode is null or p_mode not in ('auto', 'manuel', 'sans_ia') then raise exception 'Réglage inconnu' using errcode = 'P0001', detail = 'mode_invalide'; end if;
  select n.mode_ia into v_mode from public.carnet_pas_de_bl n where n.id = p_id and n.archive_le is null for update;
  if not found then raise exception 'Lien introuvable' using errcode = 'P0001', detail = 'nom_introuvable'; end if;
  if v_mode is distinct from p_mode_vu then raise exception 'Ce réglage vient de changer' using errcode = 'P0001', detail = 'a_change'; end if;
  if v_mode <> p_mode or p_mode = 'manuel' then
    perform set_config('app.pas_de_bl_porte', 'reglage', true);
    update public.carnet_pas_de_bl set mode_ia = p_mode, auto_depuis = case when p_mode = 'auto' then now() end,
           suite_depuis = case when p_mode = 'manuel' then coalesce((select max(v.ordre) from public.carnet_pas_de_bl_verdicts v where v.lien_id = p_id), 0) else suite_depuis end
     where id = p_id;
    perform set_config('app.pas_de_bl_porte', '', true);
  end if;
  return p_id;
end $$;

-- Le lien est archivé : les factures déjà rangées ne changent pas, et le prochain « Aucun BL » en fera naître un neuf.
create or replace function public.supprimer_lien_pas_de_bl(p_id uuid) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
begin
  if not public.geste_d_une_personne() or public.par_ou_courant() is distinct from 'ecran' then raise exception 'Un lien se supprime dans les Réglages, par une personne' using errcode = 'P0001', detail = 'voie_refusee'; end if;
  perform 1 from public.carnet_pas_de_bl n where n.id = p_id and n.archive_le is null for update;
  if not found then raise exception 'Lien introuvable' using errcode = 'P0001', detail = 'nom_introuvable'; end if;
  perform set_config('app.pas_de_bl_porte', 'reglage', true);
  update public.carnet_pas_de_bl set archive_le = now(), archive_par = public.utilisateur_courant() where id = p_id;
  perform set_config('app.pas_de_bl_porte', '', true);
  return p_id;
end $$;

-- ------------------------------------------------------------------ 5. Les droits (à CHAQUE passage). n8n et les robots : aucun.
revoke all on public.carnet_pas_de_bl, public.carnet_pas_de_bl_verdicts, public.v_bl_habitudes_facture, public.v_carnet_pas_de_bl from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_bl_habitudes_facture, public.v_carnet_pas_de_bl to porte;
grant select, insert on public.carnet_pas_de_bl, public.carnet_pas_de_bl_verdicts to porte;
grant update (mode_ia, suite_depuis, auto_depuis, archive_le, archive_par) on public.carnet_pas_de_bl to porte;
do $$
declare f text;
begin
  execute 'grant usage on sequence ' || pg_get_serial_sequence('public.carnet_pas_de_bl_verdicts', 'ordre') || ' to porte';
  foreach f in array array['validations_de_suite_pas_de_bl(uuid)', 'carnet_pas_de_bl_garde()', 'carnet_pas_de_bl_noter(uuid, uuid, uuid, text)', 'retenir_pas_de_bl(uuid, uuid, text)',
                           'achats_bl_choix_retenir()', 'habitudes_bl_de_facture(uuid)', 'regler_mode_pas_de_bl(uuid, text, text)', 'supprimer_lien_pas_de_bl(uuid)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 6. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('carnet_pas_de_bl', 'source', null, null, false, 'La mémoire de « Aucun BL » : chez un fournisseur, un article n''a pas de bon de livraison. Apprise des choix des personnes ; un BL choisi la retire.',
   'Un seul lien en vigueur par fournisseur et par article (index carnet_pas_de_bl_en_vigueur) ; les anciens liens archivés portent la même clé.'),
  ('carnet_pas_de_bl_verdicts', 'source', null, null, false, 'Ce qu''une personne a fait de l''habitude « Aucun BL » d''un article, ligne par ligne. Écrit tout seul au moment du choix.',
   'Un historique en ajout seul : plusieurs lignes par endroit (la dernière fait foi), donc pas de clé unique.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier, archive_le = null;
select public.poser_liste_tables_journal();
do $$ declare t text; begin
  foreach t in array array['carnet_pas_de_bl', 'carnet_pas_de_bl_verdicts'] loop
    perform public.poser_listes_socle(t); perform public.poser_par_ou(t); perform public.poser_id_fige(t);
  end loop;
end $$;
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Ces lignes s''écrivent toutes seules quand une personne choisit « Aucun BL » sur la fiche d''une facture.'
 where objet in ('carnet_pas_de_bl', 'carnet_pas_de_bl_verdicts') and espace_id = public.espace_courant();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select x.o, x.c, 'saisi', 'non', x.p, true
  from (select 'carnet_pas_de_bl' as o, unnest(array['fournisseur_id', 'cle', 'code', 'designation', 'archive_le']) as c, 'Un lien ne se modifie pas : un autre choix sur une facture prend sa place.' as p
        union all select 'carnet_pas_de_bl', unnest(array['mode_ia', 'suite_depuis', 'auto_depuis']), 'L''étoile d''un lien se change sur la fiche d''une facture ou dans les Réglages.'
        union all select 'carnet_pas_de_bl_verdicts', unnest(array['lien_id', 'facture_id', 'ligne_id', 'verdict', 'archive_le']), 'Écrit tout seul au moment du choix : il ne se modifie pas.') x
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
