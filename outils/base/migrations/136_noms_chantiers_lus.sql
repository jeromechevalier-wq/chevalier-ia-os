-- 136 : LE CHANTIER LU SUR LE BON DE LIVRAISON EST PROPOSÉ, ET LES ÉCRITURES RETENUES (AF5a, décisions de Jérôme du 20/12/2026 ; écran : étape « Chantiers » de la fiche d'une facture
-- et Réglages › Achats › « Noms de chantiers lus »).
-- PLAN : PAS ENCORE INSTALLÉE. ADDITIVE : aucune ligne existante n'est écrite, aucune fonction ni vue installée n'est redéfinie (affecter_facture de 100 n'est PAS touchée), aucune
-- fonction « security definer ». À installer dans chaque espace qui a les Achats, APRÈS 100 (AF1) : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après.
-- Elle ne dépend NI de 088 (R0), NI de 104 (R1), ni de 108 : seulement de 001, 002, 004, 050 et 100. Rejouable.
--
-- Ce que fait ce fichier :
--   1. norme_nom_chantier(texte) : la clé de comparaison d'un nom de chantier : sans casse, sans accents, sans ponctuation, espaces multiples réduits. AUCUNE ressemblance floue.
--      nom_chantier_est_depot(clé) : « Dépôt » et ses variantes (la clé commence par « depot », après un petit mot « au », « le », « du », « notre » éventuel) : jamais proposé, jamais retenu.
--   2. noms_chantiers_lus (SOURCE) : une écriture lue sur un bon (texte d'origine + clé) → un chantier, par espace. Une seule ligne EN VIGUEUR par clé. « Supprimer » = archiver
--      (archive_le) : l'écriture n'est plus proposée et pourra être réapprise ; les factures déjà rangées ne changent pas.
--   3. bons_chantiers_lus(facture) : le texte « chantier » de chaque bon de la facture (même scan affiché et mêmes bons que bons_de_facture de 100).
--      proposition_chantier_lu(texte) : UNE ligne : le chantier à proposer (ou rien) et pourquoi rien (depot | inconnu | ambigu | ferme). Candidats = les chantiers non archivés dont
--      le NOM a exactement cette clé, et le chantier de l'écriture retenue en vigueur. Deux chantiers candidats : « ambigu », rien n'est proposé. Un seul, fermé : « ferme », rien.
--   4. v_chantiers_lus_bons (security_invoker) : une ligne par bon d'une facture qui porte un chantier lu, avec la proposition. LECTURE SEULE : rien n'est enregistré tant que la
--      personne n'a pas validé (la validation est un geste affecter_facture ordinaire) ; une proposition ne compte donc dans aucun pourcentage.
--   5. La mémoire : déclencheur APRÈS insertion sur affectations_achats (réponse « Où », niveau bon, un chantier, posée par une personne) : si l'écriture du bon est encore INCONNUE
--      (ni le nom d'un chantier, ni une écriture en vigueur, ni « dépôt »), elle est retenue vers le chantier choisi. Déjà connue : rien (le choix vaut pour cette facture seulement).
--      Même porte pour l'écran et l'assistant : c'est la base qui retient.
--   6. v_noms_chantiers_lus (security_invoker) : la table des Réglages (écrit, chantier, « fermé », retenu le, nombre de bons lus qui portent cette écriture).
--   7. retirer_nom_chantier_lu(id) : « Supprimer » (archive) ; une personne, par l'écran ou son assistant ; jamais n8n ni un robot.
--   8. Droits, registre, mode d'emploi, copie dans chaque espace.
-- Refus : errcode P0001 et un code dans « detail » : voie_refusee, personne_obligatoire, nom_introuvable ; nom_par_bouton, cle_metier_figee, nom_depot (écriture directe dans la table).
-- EN-TÊTE DE MISE EN SERVICE : (1) après 100 ; (2) après un rejeu de 007 (qui redonne des droits à tous les rôles) : rejouer 136 ; (3) retour arrière : scripts/136-revenir.sql.
-- CALCUL À CONNAÎTRE : « Proposé (N fois) » relit les bons de TOUTES les factures de l'espace (une passe, et rien du tout tant qu'aucune écriture n'est retenue) :
-- réservé à la page des Réglages, jamais à une liste. À MESURER sur la base d'essai (volume réel) avant d'installer.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.affectations_achats') is null or to_regclass('public.chantiers') is null or to_regclass('public.factures_identite') is null
     or to_regclass('public.factures_scans') is null or to_regclass('public.factures_decisions') is null
     or to_regprocedure('public.bons_de_facture(uuid)') is null or to_regprocedure('public.par_ou_courant()') is null
     or to_regprocedure('public.est_personne_valide(text)') is null or to_regprocedure('public.preparer_espaces()') is null then
    raise exception '136 demande les migrations 001, 002, 004, 050 et 100';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La clé de comparaison et « dépôt »
create or replace function public.norme_nom_chantier(p_texte text) returns text
language sql immutable parallel safe
set search_path = public, pg_temp as $$
  select nullif(btrim(regexp_replace(
           translate(replace(replace(lower(coalesce(p_texte, '')), 'œ', 'oe'), 'æ', 'ae'),
                     'àâäáãåçéèêëíìîïñóòôöõúùûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy'),
           '[^a-z0-9]+', ' ', 'g')), '')
$$;
create or replace function public.nom_chantier_est_depot(p_cle text) returns boolean
language sql immutable parallel safe
set search_path = public, pg_temp as $$
  select coalesce(p_cle ~ '^((au|le|du|notre) )?depots?( |$)', false)
$$;

-- ------------------------------------------------------------------ 2. La table des écritures retenues
create table if not exists public.noms_chantiers_lus (
  id uuid primary key default gen_random_uuid(),
  ecrit text not null,                                                                  -- le texte tel qu'il a été lu sur le bon, la première fois
  cle text not null,                                                                    -- norme_nom_chantier(ecrit) : la clé de comparaison
  chantier_id uuid not null
);
select public.poser_socle('noms_chantiers_lus');
alter table public.noms_chantiers_lus drop constraint if exists noms_chantiers_lus_chantier_fk;
alter table public.noms_chantiers_lus add constraint noms_chantiers_lus_chantier_fk foreign key (espace_id, chantier_id) references public.chantiers (espace_id, id);
alter table public.noms_chantiers_lus drop constraint if exists noms_chantiers_lus_ecrit_plein;
alter table public.noms_chantiers_lus add constraint noms_chantiers_lus_ecrit_plein check (char_length(btrim(ecrit)) between 1 and 200 and char_length(cle) >= 1);
create unique index if not exists noms_chantiers_lus_une_par_cle on public.noms_chantiers_lus (espace_id, cle) where archive_le is null;
create index if not exists noms_chantiers_lus_chantier_idx on public.noms_chantiers_lus (espace_id, chantier_id);
comment on table public.noms_chantiers_lus is 'Les noms de chantiers lus sur les bons de livraison et retenus : une écriture (texte lu) désigne un chantier. Retenue toute seule quand une personne choisit un chantier pour une écriture encore inconnue ; supprimée (archivée) depuis Réglages › Achats.';
comment on column public.noms_chantiers_lus.ecrit is 'Le texte tel qu''il a été lu sur le bon de livraison, la première fois.';
comment on column public.noms_chantiers_lus.cle is 'La clé de comparaison : sans casse, sans accents, sans ponctuation, espaces réduits (norme_nom_chantier).';
comment on column public.noms_chantiers_lus.chantier_id is 'Le chantier proposé quand un bon porte cette écriture.';

-- Le cadenas : la table ne s'écrit que sous la marque posée par la mémoire (déclencheur) et par retirer_nom_chantier_lu, jamais par un rôle de robot. Une écriture ne change
-- ni de texte ni de chantier (on la supprime, elle sera réapprise) ; une ligne archivée le reste.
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
     or (old.archive_le is not null and new.archive_le is distinct from old.archive_le) then
    raise exception 'Une écriture retenue ne se modifie pas : supprime-la, elle sera réapprise' using errcode = 'P0001', detail = 'cle_metier_figee';
  end if;
  return new;
end $$;
drop trigger if exists ab_noms_chantiers_lus_garde on public.noms_chantiers_lus;
create trigger ab_noms_chantiers_lus_garde before insert or update on public.noms_chantiers_lus for each row execute function public.noms_chantiers_lus_garde();

-- ------------------------------------------------------------------ 3. Le chantier lu de chaque bon, et la proposition
-- Même scan affiché que bons_de_facture (100) : le dernier scan, ou, pour une facture décidée, le dernier arrivé avant la décision. Seuls les bons que bons_de_facture rend
-- (les bons « justes », ceux de l'écran) sont lus ; le texte est celui de extraction.bons[rang].chantier. Un numéro en double : le premier bon.
create or replace function public.bons_chantiers_lus(p_facture_id uuid)
returns table(numero text, chantier_lu text)
language sql
set search_path = public, pg_temp as $$
  select distinct on (b.numero) b.numero, btrim(e.v ->> 'chantier')
    from (select (select s0.extraction from public.factures_scans s0
                   where s0.facture_id = p_facture_id
                   order by (d.decision not in ('accepter', 'refuser') or d.decision is null or s0.copie_le <= d.decide_le) desc, s0.rang desc
                   limit 1) as extraction
            from (select 1) un
            left join lateral (select d0.decision, d0.decide_le from public.factures_decisions d0 where d0.facture_id = p_facture_id order by d0.rang desc limit 1) d on true) s
   cross join lateral public.bons_de_facture(p_facture_id) b
   cross join lateral jsonb_array_elements(case when jsonb_typeof(s.extraction -> 'bons') = 'array' then s.extraction -> 'bons' else '[]'::jsonb end) with ordinality e(v, o)
   where e.o = b.rang and jsonb_typeof(e.v -> 'chantier') = 'string' and btrim(e.v ->> 'chantier') <> ''
   order by b.numero, b.rang
$$;

-- Toujours UNE ligne. chantier_id rempli = proposé ; sinon `raison` dit pourquoi (depot | inconnu | ambigu | ferme). `source` : nom (le nom exact d'un chantier) ou ecriture (retenue).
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

-- ------------------------------------------------------------------ 4. La vue des propositions (une ligne par bon qui porte un chantier lu)
create or replace view public.v_chantiers_lus_bons with (security_invoker = true) as
select i.espace_id, i.id as facture_id, b.numero as bon_numero, b.chantier_lu, p.chantier_id as chantier_propose_id, p.source, p.raison
  from public.factures_identite i
 cross join lateral public.bons_chantiers_lus(i.id) b
 cross join lateral public.proposition_chantier_lu(b.chantier_lu) p;
comment on view public.v_chantiers_lus_bons is 'Le chantier lu sur chaque bon de livraison d''une facture, et le chantier proposé (nom exact d''un chantier ou écriture retenue). Rien n''est enregistré : la personne valide.';

-- ------------------------------------------------------------------ 5. La mémoire : une écriture encore inconnue est retenue quand une personne choisit le chantier du bon
create or replace function public.noms_chantiers_lus_retenir() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_texte text; v_cle text;
begin
  select b.chantier_lu into v_texte from public.bons_chantiers_lus(new.facture_id) b where b.numero = new.bon_numero;
  v_cle := public.norme_nom_chantier(v_texte);
  if v_cle is null or public.nom_chantier_est_depot(v_cle) then
    return null;
  end if;
  -- Déjà connue (le nom d'un chantier, ou une écriture en vigueur) : le choix vaut pour cette facture seulement.
  if exists (select 1 from public.chantiers ch where not ch.archive and public.norme_nom_chantier(ch.nom) = v_cle)
     or exists (select 1 from public.noms_chantiers_lus n where n.cle = v_cle and n.archive_le is null) then
    return null;
  end if;
  perform set_config('app.noms_chantiers_lus_porte', '1', true);
  insert into public.noms_chantiers_lus (ecrit, cle, chantier_id) values (left(v_texte, 200), v_cle, new.chantier_id)
    on conflict (espace_id, cle) where archive_le is null do nothing;
  perform set_config('app.noms_chantiers_lus_porte', '', true);
  return null;
end $$;
drop trigger if exists zz_noms_chantiers_lus_retenir on public.affectations_achats;
create trigger zz_noms_chantiers_lus_retenir after insert on public.affectations_achats for each row
  when (new.question = 'ou' and new.niveau = 'bon' and new.reponse = 'chantier' and new.chantier_id is not null and new.bon_numero is not null and new.origine = 'personne')
  execute function public.noms_chantiers_lus_retenir();

-- ------------------------------------------------------------------ 6. La table des Réglages
create or replace view public.v_noms_chantiers_lus with (security_invoker = true) as
with retenues as (select distinct n0.cle from public.noms_chantiers_lus n0 where n0.archive_le is null),
portes as (   -- une passe sur les bons de toutes les factures de l'espace, SEULEMENT s'il y a au moins une écriture en vigueur (table vide : aucune facture lue),
              -- et seules les clés retenues sont comptées (relecture Fable de la PR 1285, point 3)
  select k.cle, count(*)::integer as nb
    from public.factures_identite i
   cross join lateral public.bons_chantiers_lus(i.id) b
   cross join lateral (select public.norme_nom_chantier(b.chantier_lu) as cle) k
   where exists (select 1 from retenues) and k.cle in (select r.cle from retenues r)
   group by 1
)
select n.espace_id, n.id, n.ecrit, n.chantier_id, ch.nom as chantier_nom,
       (ch.archive or ch.statut::text not in ('en_preparation', 'en_cours')) as chantier_ferme,
       n.cree_le as retenu_le, coalesce(p.nb, 0) as nb_proposes
  from public.noms_chantiers_lus n
  join public.chantiers ch on ch.id = n.chantier_id
  left join portes p on p.cle = n.cle
 where n.archive_le is null;
comment on view public.v_noms_chantiers_lus is 'Réglages › Achats › « Noms de chantiers lus » : les écritures retenues en vigueur, leur chantier, et le nombre de bons lus qui portent cette écriture.';

-- ------------------------------------------------------------------ 7. « Supprimer » : archiver une écriture retenue
create or replace function public.retirer_nom_chantier_lu(p_id uuid) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_par_ou text := public.par_ou_courant();
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_archive timestamptz;
begin
  if v_robot or coalesce(v_par_ou, '') not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt') then
    raise exception 'Une écriture se supprime par l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_qui is null or not public.est_personne_valide(v_qui) then
    raise exception 'Supprimer une écriture demande une personne connue de cet espace' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  select n.archive_le into v_archive from public.noms_chantiers_lus n where n.id = p_id for update;
  if not found then
    raise exception 'Écriture introuvable' using errcode = 'P0001', detail = 'nom_introuvable';
  end if;
  if v_archive is not null then
    return p_id;   -- déjà supprimée : rien d'écrit
  end if;
  perform set_config('app.noms_chantiers_lus_porte', '1', true);
  update public.noms_chantiers_lus set archive_le = now(), archive_par = v_qui where id = p_id;
  perform set_config('app.noms_chantiers_lus_porte', '', true);
  return p_id;
end $$;

-- ------------------------------------------------------------------ 8. Les droits (007 redonne tout à chaque rejeu : ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.noms_chantiers_lus, public.v_chantiers_lus_bons, public.v_noms_chantiers_lus from public, porte, robot_reflets, indicateurs;
grant select, insert on public.noms_chantiers_lus to porte;   -- écrite par la mémoire et par « Supprimer » (droits de l'appelant) ; le cadenas refuse le reste
grant update (archive_le, archive_par, modifie_le, modifie_par) on public.noms_chantiers_lus to porte;
grant select on public.v_chantiers_lus_bons, public.v_noms_chantiers_lus to porte;
do $$
declare f text; r text;
begin
  foreach r in array array['robot_courrier', 'robot_lecture'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.noms_chantiers_lus, public.v_chantiers_lus_bons, public.v_noms_chantiers_lus from %I', r);
    end if;
  end loop;
  foreach f in array array['norme_nom_chantier(text)', 'nom_chantier_est_depot(text)', 'bons_chantiers_lus(uuid)', 'proposition_chantier_lu(text)',
                           'noms_chantiers_lus_garde()', 'noms_chantiers_lus_retenir()', 'retirer_nom_chantier_lu(uuid)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    foreach r in array array['robot_courrier', 'robot_lecture'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function public.%s from %I', f, r);
      end if;
    end loop;
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 9. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('noms_chantiers_lus', 'source', null, null, false,
   'Les noms de chantiers lus sur les bons de livraison et retenus : une écriture désigne un chantier. Retenue toute seule quand une personne choisit le chantier d''un bon ; supprimée (archivée) depuis les Réglages.',
   'La clé est l''écriture (sans casse, accents ni ponctuation) : une seule ligne en vigueur par écriture ; les lignes supprimées restent, archivées.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_socle('noms_chantiers_lus');
select public.poser_liste_tables_journal();
select public.poser_par_ou('noms_chantiers_lus');
select public.poser_id_fige('noms_chantiers_lus');

select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Une écriture se retient toute seule quand un chantier est choisi sur un bon de livraison : elle ne s''ajoute pas à la main.'
 where objet = 'noms_chantiers_lus';
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select 'noms_chantiers_lus', c, 'saisi', 'non', 'Une écriture retenue ne se modifie pas : supprime-la dans Réglages › Achats › « Noms de chantiers lus », elle sera réapprise.', true
  from unnest(array['ecrit', 'cle', 'chantier_id', 'archive_le']) c
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
