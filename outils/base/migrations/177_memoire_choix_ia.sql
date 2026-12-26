-- 177 : LA MÉMOIRE D'UNE « COMBO BOX IA », COMMUNE AUX CHANTIERS ET AUX AGENCES : UN LIEN PAR TEXTE LU, SES DEUX COMPTEURS ET SON ÉTOILE (décisions du propriétaire du 23/12/2026 ;
-- suite de 136, 158, 166 et 175 ; écrans : case « Agence » de la fiche d'une facture, et la table des Réglages › Achats). 176 est prise par une autre PR, sans lien avec celle-ci.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 074, 088, 104, 136, 158, 166 et 175 (garde en tête) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), comptages avant et après (nombre de lignes de noms_chantiers_lus et de factures_identite inchangé). Le code marche sans elle. Rejouable.
-- Modifie des données existantes : NON. Trois colonnes sur noms_chantiers_lus (les lignes d'avant valent « chantier » et « je valide moi-même », par la valeur par défaut) et une phrase
-- d'explication. Aucune fonction « security definer ». affecter_facture (100), poser_agence_facture (175) et les deux fonctions de mémoire de 158 et 166 ne sont PAS touchées.
--
-- LES MOTS : un LIEN = « ce texte lu, chez ce fournisseur, veut dire ce choix ». UNE base pour toutes les cases : la table noms_chantiers_lus (son nom reste, la renommer casserait le rejeu
-- de 136), avec case_code = « chantier » ou « agence ». Même cadenas, même « Supprimer », mêmes compteurs, même étoile.
--
-- LE TEXTE LU QUI SERT DE CLÉ :
--   - chantier (inchangé) : le nom de chantier du bon, ou celui de toute la facture ;
--   - agence : le DÉPÔT imprimé sur la facture (adresse, code postal, ville), parce que l'agence d'une facture EST l'endroit où la marchandise a été prise (décision du 22/12/2026). Pas de
--     dépôt imprimé : le SIRET lu (14 chiffres, clé juste). Jamais le SIRET quand un dépôt est lu : un fournisseur peut imprimer le même SIRET pour tous ses dépôts, un seul lien
--     enverrait alors toutes ses factures vers la même agence. Jamais l'adresse d'en-tête ni le nom du fournisseur : ce sont ceux du siège, les mêmes partout. Ni dépôt ni SIRET : rien.
--   Comparaison EXACTE (sans casse, accents ni ponctuation : norme_nom_chantier), jamais une ressemblance. La clé d'une agence commence par « agence: », que la norme ne produit jamais :
--   un lien d'agence ne se confond donc jamais avec un lien de chantier, et l'index et les fonctions de 158 et 166 restent justes sans être touchés.
--
-- QUAND UN LIEN NAÎT : au premier choix d'une PERSONNE pour ce texte chez ce fournisseur (jamais un robot).
--   - texte inconnu, ou agence différente de la proposition : texte → le choix fait (« Arthur » → « Barbara ») ;
--   - proposition gardée : texte → la proposition, même quand le texte est déjà le nom exact du chantier (avant 177, ce cas n'était pas retenu) ;
--   - le texte est le nom exact d'un chantier et la personne en choisit un autre : texte → le chantier de ce nom, compté « autre choix » (la décision de 136 reste : un autre choix ne vaut
--     alors que pour cette facture ; un lien vers l'autre chantier rendrait le nom ambigu et plus rien ne serait proposé).
--   Ce qui était proposé pour l'agence est dit par l'écran (poser_agence_facture_proposee), car cette proposition se calcule à l'écran. Agence d'un autre fournisseur que celui de la
--   facture : rien n'est retenu.
--
-- LES DEUX COMPTEURS (vue v_choix_ia_retenus), en nombre d'endroits (un bon, ou une facture), jamais en nombre de clics :
--   nb_valides = la proposition a été gardée ; nb_autres = la personne a finalement choisi autre chose. C'est le DERNIER choix de chaque endroit qui compte : changer d'avis déplace l'endroit
--   d'un compteur à l'autre, remettre « À choisir » le retire. Un choix fait sans proposition (celui qui apprend « Arthur » → « Barbara ») ne compte pas. Un endroit où le lien n'était pas
--   proposé (chantier fermé, deux chantiers possibles, « sans IA ») ne compte pas non plus. Rien n'est rattrapé : on compte à partir de l'installation.
--   LE LIEN NE CHANGE JAMAIS TOUT SEUL, quels que soient les compteurs : une personne le supprime dans les Réglages, et il sera réappris.
--
-- L'ÉTOILE DU LIEN (mode_ia) : manuel (« je valide moi-même », le départ de tout lien), sans_ia (ce texte ne fait plus rien proposer), auto (REFUSÉ tant que le moteur qui valide seul
--   n'existe pas). Le réglage par fournisseur et par case (088) reste au-dessus : « sans IA » là-bas éteint aussi la case.
--
-- EN-TÊTE DE MISE EN SERVICE : (1) APRÈS TOUT REJEU DE 136 OU 158 (donc aussi de 007) : REJOUER 177 DANS LA MÊME TRANSACTION. Sinon l'étoile des chantiers n'est plus regardée et aucun
--   nouveau lien d'agence n'est retenu (aucun choix n'est refusé). (2) Retour arrière : scripts/177-revenir.sql, AVANT ceux de 175, 166, 158 et 136. (3) À MESURER sur le volume réel avant
--   d'installer : la vue des Réglages (elle relit les factures des fournisseurs qui ont un lien d'agence, comme 158 pour les chantiers) et v_agences_lues_factures pour une facture.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_chantiers_lus_factures') is null or to_regclass('public.v_noms_chantiers_lus_fournisseurs') is null or to_regclass('public.reglages_ia') is null
     or to_regprocedure('public.proposition_chantier_lu(text, uuid)') is null or to_regprocedure('public.scan_affiche_facture(uuid)') is null
     or to_regprocedure('public.poser_agence_facture(uuid, uuid, uuid, text, uuid)') is null then
    raise exception '177 demande les migrations 074, 088, 104, 136, 158, 166 et 175';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas (comme 104).
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La table commune : la case, l'agence choisie, l'étoile
alter table public.noms_chantiers_lus add column if not exists case_code text not null default 'chantier';
alter table public.noms_chantiers_lus add column if not exists agence_id uuid;
alter table public.noms_chantiers_lus add column if not exists mode_ia text not null default 'manuel';
alter table public.noms_chantiers_lus alter column chantier_id drop not null;
alter table public.noms_chantiers_lus drop constraint if exists noms_chantiers_lus_agence_fk;
alter table public.noms_chantiers_lus add constraint noms_chantiers_lus_agence_fk foreign key (espace_id, agence_id) references public.etablissements_fournisseur (espace_id, id);
-- Reprise du 26/12/2026 (rester rejouable après 220, sans rien changer à ce que 177 installe : REGLES.md) : la règle « un choix » n'est reposée que tant que les colonnes de 220 n'existent pas.
-- Ensuite c'est 220 qui la porte. Condition de STRUCTURE, jamais de données.
do $choix$ begin
if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'noms_chantiers_lus' and column_name = 'personne_ref') then
alter table public.noms_chantiers_lus drop constraint if exists noms_chantiers_lus_un_choix;
alter table public.noms_chantiers_lus add constraint noms_chantiers_lus_un_choix check (
  (case_code = 'chantier' and chantier_id is not null and agence_id is null and cle not like 'agence:%')
  or (case_code = 'agence' and agence_id is not null and chantier_id is null and cle like 'agence:_%'));
end if;
end $choix$;
select public.poser_contrainte_liste('noms_chantiers_lus', 'noms_chantiers_lus_mode_liste', 'mode_ia = any (array[''auto'', ''manuel'', ''sans_ia''])');
create index if not exists noms_chantiers_lus_agence_idx on public.noms_chantiers_lus (espace_id, agence_id) where agence_id is not null;
comment on table public.noms_chantiers_lus is 'La mémoire des cases où une proposition est faite d''après un texte lu : chez un fournisseur, un texte lu désigne un choix (un chantier ou une agence, selon case_code). Retenu tout seul quand une personne choisit ; jamais modifié tout seul ; supprimé (archivé) depuis Réglages › Achats.';
comment on column public.noms_chantiers_lus.case_code is 'La case concernée : chantier ou agence.';
comment on column public.noms_chantiers_lus.agence_id is 'L''agence proposée quand une facture de ce fournisseur porte ce texte (case « agence » seulement).';
comment on column public.noms_chantiers_lus.mode_ia is 'L''étoile du lien : manuel (une personne valide la proposition, le départ), sans_ia (ce texte ne fait rien proposer), auto (validation automatique, pas encore disponible).';

-- ------------------------------------------------------------------ 2. Le cadenas (corps de 158 ; ajouts marqués « 177 »). mode_ia est la seule colonne qui bouge, par regler_mode_choix_ia.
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
    if new.cle is null or (new.case_code = 'chantier' and public.nom_chantier_est_depot(new.cle)) then   -- 177 : « Dépôt … » est justement ce que l'on lit pour une agence
      raise exception '« Dépôt » ou un texte vide ne se retient pas' using errcode = 'P0001', detail = 'nom_depot';
    end if;
    if new.case_code = 'agence' then new.cle := 'agence:' || new.cle; end if;   -- 177
    if new.fournisseur_id is null then
      raise exception 'Une écriture se retient pour un fournisseur : celui de la facture n''est pas reconnu' using errcode = 'P0001', detail = 'fournisseur_inconnu';
    end if;
    return new;
  end if;
  if new.ecrit is distinct from old.ecrit or new.cle is distinct from old.cle or new.chantier_id is distinct from old.chantier_id
     or new.case_code is distinct from old.case_code or new.agence_id is distinct from old.agence_id   -- 177
     or (old.fournisseur_id is not null and new.fournisseur_id is distinct from old.fournisseur_id)
     or (old.archive_le is not null and new.archive_le is distinct from old.archive_le) then
    raise exception 'Une écriture retenue ne se modifie pas : supprime-la, elle sera réapprise' using errcode = 'P0001', detail = 'cle_metier_figee';
  end if;
  return new;
end $$;

-- La proposition d'un chantier (corps de 158 ; deux ajouts marqués « 177 ») : l'étoile éteinte d'un lien ne propose rien ; et un lien vers un chantier ARCHIVÉ s'efface devant un chantier
-- en service qui porte exactement ce nom (les noms exacts étant maintenant retenus, un chantier refait sous le même nom deviendrait sinon « ambigu »).
create or replace function public.proposition_chantier_lu(p_texte text, p_fournisseur_id uuid)
returns table(cle text, chantier_id uuid, source text, raison text)
language sql   -- volatile (défaut), comme 136 : une fonction qui lit des tables n'est pas « stable »
set search_path = public, pg_temp as $$
  with c as (select public.norme_nom_chantier(p_texte) as cle),
  eteint as (select exists (select 1 from c join public.noms_chantiers_lus n on n.cle = c.cle and n.archive_le is null and n.fournisseur_id = p_fournisseur_id and n.mode_ia = 'sans_ia') as oui),   -- 177
  noms as (
    select ch.id, 'nom'::text as source, (ch.statut::text not in ('en_preparation', 'en_cours')) as ferme
      from c join public.chantiers ch on public.norme_nom_chantier(ch.nom) = c.cle
     where c.cle is not null and not public.nom_chantier_est_depot(c.cle) and not ch.archive
  ), candidats as (
    select * from noms
    union all
    select ch.id, 'ecriture'::text, (ch.archive or ch.statut::text not in ('en_preparation', 'en_cours'))
      from c join public.noms_chantiers_lus n on n.cle = c.cle and n.archive_le is null and n.fournisseur_id = p_fournisseur_id
      join public.chantiers ch on ch.id = n.chantier_id
     where c.cle is not null and not public.nom_chantier_est_depot(c.cle)
       and not (ch.archive and exists (select 1 from noms))   -- 177
  ), bilan as (
    select count(distinct k.id) as nb, min(k.id::text)::uuid as id, bool_or(k.ferme) as ferme from candidats k
  )
  select c.cle,
         case when b.nb = 1 and not b.ferme and not x.oui then b.id end,
         case when b.nb = 1 and not b.ferme and not x.oui then case when exists (select 1 from candidats k where k.source = 'nom') then 'nom' else 'ecriture' end end,
         case when c.cle is null or public.nom_chantier_est_depot(c.cle) then 'depot' when x.oui then 'sans_ia'
              when b.nb = 0 then 'inconnu' when b.nb > 1 then 'ambigu' when b.ferme then 'ferme' end
    from c cross join bilan b cross join eteint x
$$;

-- ------------------------------------------------------------------ 3. Ce que la personne a fait de chaque proposition (ajout seul : la dernière ligne d'un endroit fait foi)
create table if not exists public.choix_ia_verdicts (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  lien_id uuid not null,
  facture_id uuid not null,
  endroit text not null,                              -- « facture » ou « bon:<numéro> »
  verdict text not null                               -- appris | valide | autre | aucun
);
select public.poser_socle('choix_ia_verdicts');
alter table public.choix_ia_verdicts drop constraint if exists choix_ia_verdicts_lien_fk;
alter table public.choix_ia_verdicts add constraint choix_ia_verdicts_lien_fk foreign key (espace_id, lien_id) references public.noms_chantiers_lus (espace_id, id);
alter table public.choix_ia_verdicts drop constraint if exists choix_ia_verdicts_facture_fk;
alter table public.choix_ia_verdicts add constraint choix_ia_verdicts_facture_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
select public.poser_contrainte_liste('choix_ia_verdicts', 'choix_ia_verdicts_verdict_liste', 'verdict = any (array[''appris'', ''valide'', ''autre'', ''aucun''])');
select public.poser_contrainte_liste('choix_ia_verdicts', 'choix_ia_verdicts_endroit_liste', '(endroit = ''facture'' or endroit like ''bon:_%'') and char_length(endroit) <= 300');
create index if not exists choix_ia_verdicts_endroit_idx on public.choix_ia_verdicts (espace_id, lien_id, facture_id, endroit, ordre desc);
create index if not exists choix_ia_verdicts_facture_idx on public.choix_ia_verdicts (espace_id, facture_id);
drop trigger if exists choix_ia_verdicts_ajout_seul on public.choix_ia_verdicts;
create trigger choix_ia_verdicts_ajout_seul before update on public.choix_ia_verdicts for each row execute function public.ajout_seul();
comment on table public.choix_ia_verdicts is 'Ce qu''une personne a fait de la proposition d''un lien retenu, endroit par endroit (une facture ou un bon). Ajout seul : la dernière ligne d''un endroit fait foi. Les deux compteurs des Réglages en sont tirés.';
comment on column public.choix_ia_verdicts.ordre is 'Ordre sûr (identité de la base) : la dernière ligne d''un endroit fait foi.';
comment on column public.choix_ia_verdicts.lien_id is 'Le lien « texte lu → choix » qui était proposé.';
comment on column public.choix_ia_verdicts.facture_id is 'La facture où il était proposé.';
comment on column public.choix_ia_verdicts.endroit is 'L''endroit de la facture : « facture », ou « bon: » et le numéro du bon.';
comment on column public.choix_ia_verdicts.verdict is 'valide : la proposition a été gardée ; autre : la personne a choisi autre chose ; appris : ce choix a créé le lien sans proposition (ne compte pas) ; aucun : remis « À choisir » (ne compte plus).';

-- Le geste d'une personne, par l'écran ou son assistant (les conditions de 166, en un seul endroit pour les déclencheurs de ce fichier). Un robot, n8n, une migration : non.
-- Aucun droit pour les rôles des robots. L'un d'eux décide encore des factures (ancienne voie) et fait donc partir les déclencheurs des parties 5 et 6 : ils regardent d'abord si le
-- rôle a le droit d'appeler cette fonction, et ne font rien sinon (jamais une décision bloquée). Ici le rôle est regardé à part, d'abord : rien d'autre n'est appelé pour un robot.
create or replace function public.geste_d_une_personne() returns boolean
language plpgsql
set search_path = public, pg_temp as $$
begin
  if current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                               and pg_has_role(current_user, r.oid, 'USAGE'))) then
    return false;
  end if;
  return coalesce(public.est_personne_valide(public.utilisateur_courant()), false)
         and coalesce(public.par_ou_courant(), '') in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt');
end $$;

-- « Sans IA » pour toute la case chez ce fournisseur (088) : rien n'est proposé, donc rien n'est compté.
create or replace function public.case_sans_ia(p_case text, p_fournisseur_id uuid) returns boolean
language sql
set search_path = public, pg_temp as $$
  select coalesce((select r.mode from public.reglages_ia r where r.module = 'achatsfactures' and r.case_code = p_case and r.cible_type = 'fournisseur'
                      and r.cible_cle = p_fournisseur_id::text order by r.ordre desc limit 1), 'manuel') = 'sans_ia'
$$;

-- Range le verdict d'un endroit, seulement s'il change. p_propose : le lien était proposé à cet endroit ; sinon on ne range que la suite d'un endroit déjà compté (un changement d'avis).
-- Revenir au choix qui avait créé le lien sans proposition n'est pas une validation : « appris » de nouveau.
create or replace function public.noter_verdict_choix(p_lien_id uuid, p_facture_id uuid, p_endroit text, p_verdict text, p_propose boolean) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_dernier text; v_verdict text := p_verdict;
begin
  select v.verdict into v_dernier from public.choix_ia_verdicts v where v.lien_id = p_lien_id and v.facture_id = p_facture_id and v.endroit = p_endroit order by v.ordre desc limit 1;
  if v_dernier is null and (not coalesce(p_propose, false) or p_verdict = 'aucun') then return; end if;
  if v_verdict = 'valide' and exists (select 1 from public.choix_ia_verdicts v where v.lien_id = p_lien_id and v.facture_id = p_facture_id and v.endroit = p_endroit and v.verdict = 'appris') then
    v_verdict := 'appris';
  end if;
  if v_verdict is not distinct from v_dernier then return; end if;
  insert into public.choix_ia_verdicts (lien_id, facture_id, endroit, verdict) values (p_lien_id, p_facture_id, p_endroit, v_verdict);
end $$;

-- Retient un lien (la même porte pour les deux cases) ; rend son identifiant, ou rien s'il existe déjà. La mémoire n'empêche JAMAIS un choix : un cadenas d'avant 177 (rejeu de 158) qui
-- refuse un lien d'agence, ou une table refermée (136-revenir), laisse passer le choix, sans le retenir.
create or replace function public.retenir_choix_ia(p_case text, p_texte text, p_fournisseur_id uuid, p_choix_id uuid) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  begin
    perform set_config('app.noms_chantiers_lus_porte', '1', true);
    insert into public.noms_chantiers_lus (case_code, ecrit, cle, chantier_id, agence_id, fournisseur_id)   -- la clé est calculée par le cadenas
    values (p_case, left(p_texte, 200), 'a calculer', case when p_case = 'chantier' then p_choix_id end, case when p_case = 'agence' then p_choix_id end, p_fournisseur_id)
      on conflict (espace_id, fournisseur_id, cle) where archive_le is null do nothing returning id into v_id;
  exception when check_violation or raise_exception or insufficient_privilege then v_id := null;
  end;
  perform set_config('app.noms_chantiers_lus_porte', '', true);
  return v_id;
end $$;

-- ------------------------------------------------------------------ 4. L'agence : le texte lu, et ce que la mémoire propose
-- Zéro ou UNE ligne. Même scan affiché que la lecture du dépôt (scan_affiche_facture, 074), mêmes conditions qu'à l'écran (depotLu et siretPourAgence de agences.js).
create or replace function public.texte_agence_lu(p_facture_id uuid)
returns table(texte text, endroit text)
language plpgsql
set search_path = public, pg_temp as $$
declare v_x jsonb; v_cp text; v_ville text; v_siret text;
begin
  select s.extraction into v_x from public.scan_affiche_facture(p_facture_id) s;
  v_cp := regexp_replace(coalesce(v_x #>> '{depot,code_postal}', ''), '\s', '', 'g');
  v_ville := btrim(regexp_replace(coalesce(v_x #>> '{depot,ville}', ''), '[[:cntrl:][:space:]]+', ' ', 'g'));
  if v_cp ~ '^[0-9]{5}$' and public.norme_nom_chantier(v_ville) ~ '[a-z]' then
    texte := btrim(left(btrim(regexp_replace(coalesce(v_x #>> '{depot,adresse}', ''), '[[:cntrl:][:space:]]+', ' ', 'g')), 120));
    texte := btrim(left(btrim(texte || ' ' || v_cp || ' ' || v_ville), 200)); endroit := 'depot';
    return next; return;
  end if;
  v_siret := regexp_replace(coalesce(v_x #>> '{fournisseur,siret}', ''), '\D', '', 'g');
  if v_siret ~ '^[0-9]{14}$' and (public.luhn_valide(v_siret) or exists (select 1 from public.etablissements_fournisseur e where e.siret = v_siret)) then
    texte := 'SIRET ' || v_siret; endroit := 'siret';
    return next;
  end if;
end $$;

-- Le fournisseur LU de la facture : celui du SIREN lu d'abord (il est le même avant et après le choix de l'agence, contrairement à fournisseur_facture_ia, 104, qui part de l'agence).
create or replace function public.fournisseur_lu_facture(p_facture_id uuid) returns uuid
language sql
set search_path = public, pg_temp as $$
  select coalesce((select f.id from public.fournisseurs f where f.siren = i.fournisseur_siren and i.fournisseur_siren is not null order by f.id limit 1), i.fournisseur_id, e.fournisseur_id)
    from public.factures_identite i left join public.etablissements_fournisseur e on e.id = i.etablissement_id
   where i.id = p_facture_id
$$;

-- L'agence à montrer pour une agence retenue : sa cible si elle a été fusionnée ; rien si elle est désactivée.
create or replace function public.agence_effective(p_agence_id uuid) returns uuid
language sql
set search_path = public, pg_temp as $$
  select c.id from public.etablissements_fournisseur e join public.etablissements_fournisseur c on c.id = coalesce(e.fusionne_dans, e.id) where e.id = p_agence_id and c.actif
$$;

-- Zéro ligne : aucun texte lu. Sinon UNE ligne : le lien s'il existe et son agence, l'agence proposée, ou pourquoi rien (inconnu | inactive | sans_ia).
create or replace function public.proposition_agence_lue(p_facture_id uuid)
returns table(texte_lu text, endroit text, lien_id uuid, lien_agence_id uuid, agence_id uuid, raison text)
language sql
set search_path = public, pg_temp as $$
  select t.texte, t.endroit, n.id, a.id, case when n.mode_ia <> 'sans_ia' then a.id end,
         case when n.id is null then 'inconnu' when n.mode_ia = 'sans_ia' then 'sans_ia' when a.id is null then 'inactive' end
    from public.texte_agence_lu(p_facture_id) t
    left join lateral (select n0.id, n0.agence_id, n0.mode_ia from public.noms_chantiers_lus n0
                        where n0.case_code = 'agence' and n0.cle = 'agence:' || public.norme_nom_chantier(t.texte) and n0.fournisseur_id = public.fournisseur_lu_facture(p_facture_id)
                          and n0.archive_le is null) n on true
    left join lateral (select public.agence_effective(n.agence_id) as id) a on true
$$;

create or replace view public.v_agences_lues_factures with (security_invoker = true) as
select i.espace_id, i.id as facture_id, p.texte_lu, p.endroit, p.agence_id as agence_proposee_id, p.raison
  from public.factures_identite i cross join lateral public.proposition_agence_lue(i.id) p;
comment on view public.v_agences_lues_factures is 'Le texte lu qui désigne l''agence d''une facture (le dépôt imprimé, sinon le SIRET) et l''agence que la mémoire propose. Rien n''est enregistré : la personne valide. À lire pour UNE facture.';

-- La même écriture que 175, qui dit en plus CE QUE L'ÉCRAN PROPOSAIT : l'identifiant de l'agence, ou « aucune ». Tout autre texte : proposition inconnue, comme 175 seule.
create or replace function public.poser_agence_facture_proposee(p_facture_id uuid, p_agence_vue uuid, p_agence_id uuid, p_proposition text, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_r jsonb;
begin
  perform set_config('app.agence_proposee', case when p_proposition = 'aucune' or p_proposition ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_proposition else '' end, true);
  v_r := public.poser_agence_facture(p_facture_id, p_agence_vue, p_agence_id, p_qui, p_qui_id);
  perform set_config('app.agence_proposee', '', true);
  return v_r;
end $$;

-- ------------------------------------------------------------------ 5. L'agence d'une facture vient de changer : compter, ou retenir
-- Un seul déclencheur : ce choix s'écrit par plusieurs portes (la case, la décision, « changer d'agence », l'assistant), et toutes passent par factures_identite.etablissement_id.
create or replace function public.choix_ia_agence_posee() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_dit text := coalesce(current_setting('app.agence_proposee', true), '');   -- ce que l'écran proposait : un identifiant, « aucune », ou vide (pas dit)
  v_p record; v_four uuid; v_lien uuid; v_voulue uuid; v_gardee boolean;
begin
  if not has_function_privilege('public.geste_d_une_personne()', 'execute') then return null; end if;   -- un rôle de robot : rien à retenir
  if not public.geste_d_une_personne() then return null; end if;
  select * into v_p from public.proposition_agence_lue(new.id);
  if not found then return null; end if;
  v_four := public.fournisseur_lu_facture(new.id);
  v_voulue := public.agence_effective(new.etablissement_id);
  -- Un lien existe : on compte, on n'y touche JAMAIS.
  if v_p.lien_id is not null then
    perform public.noter_verdict_choix(v_p.lien_id, new.id, 'facture',
      case when new.etablissement_id is null then 'aucun' when v_voulue = v_p.lien_agence_id then 'valide' else 'autre' end,
      -- Était-il proposé ? L'écran le dit ; sinon : la facture n'avait pas d'agence, le lien en proposait une, et l'IA n'est pas éteinte pour cette case.
      case when v_dit <> '' then v_dit = v_p.agence_id::text
           else old.etablissement_id is null and v_p.agence_id is not null and not public.case_sans_ia('agence', v_four) end);
    return null;
  end if;
  -- Aucun lien : ce choix en crée un, vers une agence du fournisseur de la facture.
  if v_voulue is null or v_four is null or not exists (select 1 from public.etablissements_fournisseur e where e.id = v_voulue and e.fournisseur_id = v_four) then return null; end if;
  v_gardee := v_dit not in ('', 'aucune') and public.agence_effective(case when v_dit not in ('', 'aucune') then v_dit::uuid end) is not distinct from v_voulue;
  v_lien := public.retenir_choix_ia('agence', v_p.texte_lu, v_four, v_voulue);
  if v_lien is not null then perform public.noter_verdict_choix(v_lien, new.id, 'facture', case when v_gardee then 'valide' else 'appris' end, true); end if;
  return null;
end $$;
drop trigger if exists zz_choix_ia_agence_posee on public.factures_identite;
create trigger zz_choix_ia_agence_posee after update of etablissement_id on public.factures_identite for each row
  when (new.etablissement_id is distinct from old.etablissement_id)
  execute function public.choix_ia_agence_posee();

-- ------------------------------------------------------------------ 6. Le chantier d'un bon ou de toute la facture vient de changer : compter, et retenir un nom exact
-- (retenir un texte INCONNU reste à 158 et 166, dont les déclencheurs passent avant). p_bon : ce bon seulement ; vide : le nom lu en tête, et chaque bon qui n'a pas sa propre réponse
-- (il reçoit celle de toute la facture).
create or replace function public.choix_ia_compter_chantiers(p_facture_id uuid, p_bon text) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_four uuid := public.fournisseur_facture_ia(p_facture_id);
  v_f record; v_b record; v_x record; v_p record; v_rep text; v_ch uuid; v_lien uuid; v_lien_ch uuid; v_lien_le timestamptz; v_sans_ia boolean; v_neuf boolean;
begin
  if v_four is null then return; end if;
  v_sans_ia := public.case_sans_ia('chantier', v_four);
  -- La réponse de toute la facture (comme v_affectation_lignes, 100) : celle d'une personne, sinon le chantier relié.
  select a.reponse, a.chantier_id into v_f from public.affectations_achats a
   where a.facture_id = p_facture_id and a.question = 'ou' and a.niveau = 'facture' and a.origine = 'personne' order by a.ordre desc limit 1;
  if not found then
    select case when i.chantier_id is null then 'a_choisir' else 'chantier' end as reponse, i.chantier_id into v_f from public.factures_identite i where i.id = p_facture_id;
  end if;
  for v_x in
    select b.numero::text as numero, b.chantier_lu from public.bons_chantiers_lus(p_facture_id) b where p_bon is null or b.numero = p_bon
    union all
    select null::text, t.chantier_lu from public.nom_chantier_lu_facture(p_facture_id) t where t.endroit = 'tete' and p_bon is null
  loop
    v_rep := v_f.reponse; v_ch := v_f.chantier_id;
    if v_x.numero is not null then
      select a.reponse, a.chantier_id into v_b from public.affectations_achats a
       where a.facture_id = p_facture_id and a.question = 'ou' and a.niveau = 'bon' and a.bon_numero = v_x.numero order by a.ordre desc limit 1;
      if found and v_b.reponse <> 'comme_au_dessus' then
        continue when p_bon is null;   -- ce bon a sa propre réponse : le geste sur toute la facture ne le touche pas
        v_rep := v_b.reponse; v_ch := v_b.chantier_id;
      end if;
    end if;
    select * into v_p from public.proposition_chantier_lu(v_x.chantier_lu, v_four);
    v_neuf := false;
    select n.id, n.chantier_id, n.cree_le into v_lien, v_lien_ch, v_lien_le from public.noms_chantiers_lus n
     where n.case_code = 'chantier' and n.cle = v_p.cle and n.fournisseur_id = v_four and n.archive_le is null;
    if found then
      -- Le lien vient de naître de CE geste (158 ou 166, même transaction, rien d'autre compté) : appris, pas validé.
      v_neuf := v_lien_le = now() and v_rep = 'chantier' and v_ch = v_lien_ch
                and not exists (select 1 from public.choix_ia_verdicts v where v.lien_id = v_lien and (v.facture_id <> p_facture_id or v.verdict <> 'appris'));
    else
      -- Le texte est le nom exact d'un chantier : le lien va vers CE chantier, la proposition (que la personne l'ait gardée ou non).
      continue when v_p.source is distinct from 'nom' or v_rep = 'a_choisir';
      v_lien_ch := v_p.chantier_id;
      v_lien := public.retenir_choix_ia('chantier', v_x.chantier_lu, v_four, v_lien_ch);
      continue when v_lien is null;
    end if;
    perform public.noter_verdict_choix(v_lien, p_facture_id, case when v_x.numero is null then 'facture' else left('bon:' || v_x.numero, 300) end,
      case when v_neuf then 'appris' when v_rep = 'a_choisir' then 'aucun' when v_rep = 'chantier' and v_ch = v_lien_ch then 'valide' else 'autre' end,
      v_neuf or (v_p.chantier_id = v_lien_ch and not v_sans_ia));
  end loop;
end $$;
create or replace function public.choix_ia_chantier_pose() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if not has_function_privilege('public.geste_d_une_personne()', 'execute') then return null; end if;   -- un rôle de robot : rien à retenir
  if public.geste_d_une_personne() then
    if tg_table_name = 'affectations_achats' then perform public.choix_ia_compter_chantiers(new.facture_id, case when new.niveau = 'bon' then new.bon_numero end);
    else perform public.choix_ia_compter_chantiers(new.id, null); end if;
  end if;
  return null;
end $$;
-- Le nom « zzz_ » : après zz_noms_chantiers_lus_retenir (136, 158) et zz_noms_chantiers_lus_retenir_facture (166), qui créent le lien (ordre alphabétique).
drop trigger if exists zzz_choix_ia_chantier_pose on public.affectations_achats;
create trigger zzz_choix_ia_chantier_pose after insert on public.affectations_achats for each row
  when (new.question = 'ou' and new.niveau in ('bon', 'facture') and new.origine = 'personne')
  execute function public.choix_ia_chantier_pose();
drop trigger if exists zzz_choix_ia_chantier_pose on public.factures_identite;
create trigger zzz_choix_ia_chantier_pose after update of chantier_id on public.factures_identite for each row
  when (new.chantier_id is distinct from old.chantier_id)
  execute function public.choix_ia_chantier_pose();

-- ------------------------------------------------------------------ 7. L'étoile d'un lien : le geste d'une personne, depuis les Réglages
-- p_mode_vu : le réglage que la personne avait sous les yeux. « auto » est refusé tant que le moteur qui valide seul n'existe pas (un réglage qui ne fait rien n'est jamais proposé).
create or replace function public.regler_mode_choix_ia(p_id uuid, p_mode text, p_mode_vu text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_mode text;
begin
  if not public.geste_d_une_personne() then
    raise exception 'Le réglage d''un lien se change par une personne, à l''écran ou par son assistant' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if p_mode is null or p_mode not in ('auto', 'manuel', 'sans_ia') then
    raise exception 'Réglage inconnu' using errcode = 'P0001', detail = 'mode_invalide';
  end if;
  if p_mode = 'auto' then
    raise exception 'La validation automatique n''existe pas encore' using errcode = 'P0001', detail = 'auto_indisponible';
  end if;
  select n.mode_ia into v_mode from public.noms_chantiers_lus n where n.id = p_id and n.archive_le is null for update;
  if not found then
    raise exception 'Lien introuvable' using errcode = 'P0001', detail = 'nom_introuvable';
  end if;
  if v_mode is distinct from p_mode_vu then
    raise exception 'Ce réglage vient de changer' using errcode = 'P0001', detail = 'a_change';
  end if;
  if v_mode <> p_mode then
    perform set_config('app.noms_chantiers_lus_porte', '1', true);
    update public.noms_chantiers_lus set mode_ia = p_mode where id = p_id;
    perform set_config('app.noms_chantiers_lus_porte', '', true);
  end if;
  return p_id;
end $$;

-- ------------------------------------------------------------------ 8. La table des Réglages : tous les liens en vigueur, leur étoile et leurs deux compteurs
-- Une vue NEUVE (celle de 158 reste, pour le repli de l'écran, et compte « Proposé » pour les chantiers). « Proposé » d'une agence : les factures de ce fournisseur qui portent ce texte.
create or replace view public.v_choix_ia_retenus with (security_invoker = true) as
with agences as (select distinct n0.fournisseur_id, n0.cle from public.noms_chantiers_lus n0 where n0.case_code = 'agence' and n0.archive_le is null),
portes as (   -- aucune facture lue si aucun lien d'agence ; et seules celles des fournisseurs qui en ont un
  select f.fournisseur_id, k.cle, count(*)::integer as nb
    from public.factures_identite i
   cross join lateral (select public.fournisseur_lu_facture(i.id) as fournisseur_id offset 0) f
   cross join lateral (select 'agence:' || public.norme_nom_chantier(t.texte) as cle from public.texte_agence_lu(i.id) t where f.fournisseur_id in (select a.fournisseur_id from agences a)) k
   where exists (select 1 from agences) and (f.fournisseur_id, k.cle) in (select a.fournisseur_id, a.cle from agences a)
   group by 1, 2
),
comptes as (
  select d.lien_id, count(*) filter (where d.verdict = 'valide')::integer as nb_valides, count(*) filter (where d.verdict = 'autre')::integer as nb_autres
    from (select distinct on (v.lien_id, v.facture_id, v.endroit) v.lien_id, v.verdict from public.choix_ia_verdicts v order by v.lien_id, v.facture_id, v.endroit, v.ordre desc) d
   group by 1
)
select n.espace_id, n.id, n.case_code, n.ecrit, n.fournisseur_id, fo.nom as fournisseur_nom, coalesce(n.chantier_id, n.agence_id) as choix_id,
       case n.case_code when 'chantier' then ch.nom else coalesce(nullif(btrim(ag.nom_agence), ''), nullif(btrim(ag.ville), ''), ag.siret) end as choix_nom,
       case n.case_code when 'chantier' then (ch.archive or ch.statut::text not in ('en_preparation', 'en_cours')) else public.agence_effective(n.agence_id) is null end as choix_ferme,
       n.mode_ia, n.cree_le as retenu_le, coalesce(vc.nb_proposes, p.nb, 0) as nb_proposes, coalesce(c.nb_valides, 0) as nb_valides, coalesce(c.nb_autres, 0) as nb_autres
  from public.noms_chantiers_lus n
  left join public.chantiers ch on ch.id = n.chantier_id
  left join public.etablissements_fournisseur ag on ag.id = n.agence_id
  left join public.fournisseurs fo on fo.id = n.fournisseur_id
  left join public.v_noms_chantiers_lus_fournisseurs vc on vc.id = n.id
  left join portes p on n.case_code = 'agence' and p.fournisseur_id = n.fournisseur_id and p.cle = n.cle
  left join comptes c on c.lien_id = n.id
 where n.archive_le is null;
comment on view public.v_choix_ia_retenus is 'Réglages › Achats : les liens « texte lu → choix » en vigueur (chantiers et agences), leur étoile, le nombre de fois où la proposition a été validée et le nombre de fois où une personne a choisi autre chose.';

-- ------------------------------------------------------------------ 9. Les droits (à CHAQUE passage). Un lien : archivé (136) ou son étoile changée, rien d'autre.
revoke all on public.choix_ia_verdicts, public.v_agences_lues_factures, public.v_choix_ia_retenus from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.choix_ia_verdicts to porte;
grant update (mode_ia) on public.noms_chantiers_lus to porte;
grant select on public.v_agences_lues_factures, public.v_choix_ia_retenus to porte;
do $$
declare f text;
begin
  foreach f in array array['noms_chantiers_lus_garde()', 'proposition_chantier_lu(text, uuid)', 'geste_d_une_personne()', 'case_sans_ia(text, uuid)',
                           'noter_verdict_choix(uuid, uuid, text, text, boolean)', 'retenir_choix_ia(text, text, uuid, uuid)', 'texte_agence_lu(uuid)', 'fournisseur_lu_facture(uuid)',
                           'agence_effective(uuid)', 'proposition_agence_lue(uuid)', 'poser_agence_facture_proposee(uuid, uuid, uuid, text, text, uuid)', 'choix_ia_agence_posee()',
                           'choix_ia_compter_chantiers(uuid, text)', 'choix_ia_chantier_pose()', 'regler_mode_choix_ia(uuid, text, text)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 10. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('choix_ia_verdicts', 'source', null, null, false,
   'Ce qu''une personne a fait de la proposition d''un lien retenu (validée, autre choix), endroit par endroit. Écrit tout seul par la base au moment du choix ; les deux compteurs des Réglages en sont tirés.',
   'Un historique en ajout seul : plusieurs lignes par endroit (la dernière fait foi), donc pas de clé unique.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
update public.registre_tables
   set explication = 'La mémoire des propositions (chantier d''un bon ou d''une facture, agence d''une facture) : chez un fournisseur, un texte lu désigne un choix. Retenu tout seul quand une personne choisit ; jamais modifié tout seul ; supprimé (archivé) depuis les Réglages.'
 where nom_table = 'noms_chantiers_lus' and espace_id = public.espace_courant();
select public.poser_listes_socle('choix_ia_verdicts');
select public.poser_liste_tables_journal();
select public.poser_par_ou('choix_ia_verdicts');
select public.poser_id_fige('choix_ia_verdicts');
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Ces lignes s''écrivent toutes seules quand une personne valide une proposition ou choisit autre chose.'
 where objet = 'choix_ia_verdicts' and espace_id = public.espace_courant();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select x.o, x.c, 'saisi', 'non', x.p, true
  from (select 'choix_ia_verdicts' as o, unnest(array['lien_id', 'facture_id', 'endroit', 'verdict']) as c, 'Écrit tout seul au moment du choix : il ne se modifie pas.' as p
        union all select 'noms_chantiers_lus', unnest(array['case_code', 'agence_id']), 'Un lien retenu ne se modifie pas : supprime-le dans Réglages › Achats, il sera réappris.'
        union all select 'noms_chantiers_lus', 'mode_ia', 'L''étoile d''un lien se change dans Réglages › Achats.') x
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
