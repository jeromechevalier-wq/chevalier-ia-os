-- 158 : RETOUR ARRIÈRE (pas une migration ; joué par le test 158 : critère NF-10). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE.
--   Il remet le comportement de 136 : une écriture retenue vaut pour TOUS les fournisseurs (propositions et mémoire communes).
--   Il GARDE la colonne fournisseur_id et l'index par fournisseur (rejouer 136 seule ne suffit donc pas : sa mémoire vise un index qui n'existe plus) ; la mémoire continue d'écrire
--   le fournisseur quand il est trouvé, sans l'exiger.
--   Il retire à `porte` la lecture de v_noms_chantiers_lus_fournisseurs : l'écran se replie seul sur l'ancienne table, sans colonne « Fournisseur ».
--   À SAVOIR : deux fournisseurs qui ont la même écriture vers deux chantiers donnent alors « ambigu » : rien n'est proposé pour cette écriture.
--   Pour tout remettre : migrations/158_noms_chantiers_par_fournisseur.sql (rejouable ; elle reprend aussi les écritures nées entre-temps sans fournisseur, si elle le retrouve).
--   ORDRE, pour retirer aussi 136 : 158-revenir.sql (ce script) AVANT 136-revenir.sql, jamais l'inverse.
--   ATTENTION, tant que l'on reste en état « retour arrière » :
--     - après un rejeu de 136, REJOUER CE SCRIPT DANS LA MÊME TRANSACTION : 136 remet sa mémoire, qui vise un index qui n'existe plus ; choisir le chantier d'un bon serait REFUSÉ ;
--     - après un rejeu de 007 (droits), qui redonne la vue à `porte` : rejouer 136, puis ce script.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regprocedure('public.proposition_chantier_lu(text, uuid)') is null then
    raise exception '158-revenir : la migration 158 n''est pas installée';
  end if;
end $$;

-- 1. La proposition commune (corps de 136) et la vue des bons qui l'appelle.
create or replace function public.proposition_chantier_lu(p_texte text)
returns table(cle text, chantier_id uuid, source text, raison text)
language sql   -- volatile (défaut) : règle 6 de 100, une fonction qui lit des tables n'est pas « stable » (relecture Fable de la PR 1285)
set search_path = public, pg_temp as $$
  with c as (select public.norme_nom_chantier(p_texte) as cle),
  candidats as (
    select ch.id, 'nom'::text as source, (ch.statut::text not in ('en_preparation', 'en_cours')) as ferme
      from c join public.chantiers ch on public.norme_nom_chantier(ch.nom) = c.cle
     where c.cle is not null and not public.nom_chantier_est_depot(c.cle) and not ch.archive
    union all
    select ch.id, 'ecriture'::text, (ch.archive or ch.statut::text not in ('en_preparation', 'en_cours'))
      from c join public.noms_chantiers_lus n on n.cle = c.cle and n.archive_le is null
      join public.chantiers ch on ch.id = n.chantier_id
     where c.cle is not null and not public.nom_chantier_est_depot(c.cle)
  ), bilan as (
    select count(distinct k.id) as nb, min(k.id::text)::uuid as id, min(k.source) as source, bool_or(k.ferme) as ferme from candidats k   -- min : « ecriture » < « nom »
  )
  select c.cle,
         case when b.nb = 1 and not b.ferme then b.id end,
         case when b.nb = 1 and not b.ferme then case when exists (select 1 from candidats k where k.source = 'nom') then 'nom' else 'ecriture' end end,
         case when c.cle is null or public.nom_chantier_est_depot(c.cle) then 'depot'
              when b.nb = 0 then 'inconnu' when b.nb > 1 then 'ambigu' when b.ferme then 'ferme' end
    from c cross join bilan b
$$;
create or replace view public.v_chantiers_lus_bons with (security_invoker = true) as
select i.espace_id, i.id as facture_id, b.numero as bon_numero, b.chantier_lu, p.chantier_id as chantier_propose_id, p.source, p.raison
  from public.factures_identite i
 cross join lateral public.bons_chantiers_lus(i.id) b
 cross join lateral public.proposition_chantier_lu(b.chantier_lu) p;
comment on view public.v_chantiers_lus_bons is 'Le chantier lu sur chaque bon de livraison d''une facture, et le chantier proposé (nom exact d''un chantier ou écriture retenue). Rien n''est enregistré : la personne valide.';

-- 2. Le cadenas de 158, sans l'obligation du fournisseur.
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
    return new;
  end if;
  if new.ecrit is distinct from old.ecrit or new.cle is distinct from old.cle or new.chantier_id is distinct from old.chantier_id
     or (old.fournisseur_id is not null and new.fournisseur_id is distinct from old.fournisseur_id)   -- 158 : figé, sauf de vide à rempli (le rattrapage d'un retour à 158)
     or (old.archive_le is not null and new.archive_le is distinct from old.archive_le) then
    raise exception 'Une écriture retenue ne se modifie pas : supprime-la, elle sera réapprise' using errcode = 'P0001', detail = 'cle_metier_figee';
  end if;
  return new;
end $$;

-- 3. La mémoire commune (136), sans viser un index par son nom de colonnes.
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
  v_fournisseur := public.fournisseur_facture_ia(new.facture_id);   -- écrit quand il est trouvé : un retour à 158 ne perd rien
  -- Déjà connue (le nom d'un chantier, ou une écriture en vigueur, quel que soit le fournisseur : 136) : le choix vaut pour cette facture seulement.
  if exists (select 1 from public.chantiers ch where not ch.archive and public.norme_nom_chantier(ch.nom) = v_cle)
     or exists (select 1 from public.noms_chantiers_lus n where n.cle = v_cle and n.archive_le is null) then
    return null;
  end if;
  perform set_config('app.noms_chantiers_lus_porte', '1', true);
  insert into public.noms_chantiers_lus (ecrit, cle, chantier_id, fournisseur_id) values (left(v_texte, 200), v_cle, new.chantier_id, v_fournisseur)
    on conflict do nothing;
  perform set_config('app.noms_chantiers_lus_porte', '', true);
  return null;
end $$;

-- 4. La table des Réglages par fournisseur n'est plus lue : l'écran se replie sur v_noms_chantiers_lus.
revoke all on public.v_noms_chantiers_lus_fournisseurs from public, porte, robot_reflets, indicateurs;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
