-- 139 : la LECTURE du numéro des bons de livraison (BL) scannés (rapprochement des BL, PR A, 21/12/2026). Aucun écran ; aucune porte (les gestes d'une personne viennent avec la PR B).
-- PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, avec l'accord du propriétaire : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après identiques,
-- dans chaque espace qui a le module Achats. Prérequis : 057 (achats_bl_recus), 058 (rôle robot_lecture), 083 (voie robot:routine), 105 (couts_ia.lecture_ref) et le socle.
-- Aucune ligne existante n'est touchée : création de tables, de fonctions, d'une vue, de lignes de registre et de mode d'emploi.
--
-- L'INSTALLATION NE LANCE AUCUNE LECTURE PAYANTE DE L'EXISTANT. La routine (functions/src/base/lecture-bl.js) ne lit QUE :
--   (a) les BL rangés APRÈS l'installation de 139 (cree_le >= bl_lecture_depuis(), date posée une fois pour toutes à la première installation, jamais avancée par un rejeu) ;
--   (b) les BL plus anciens qu'une personne a demandé de reprendre, PAR LOTS, avec la fonction bl_reprise_preparer (compte propriétaire seulement, script scripts/139-reprise-bl.sql) :
--       un essai à blanc annonce d'abord le nombre de BL à reprendre et une estimation du coût en euros (moyenne des lectures déjà payées dans CETTE base), sans rien écrire.
--
-- Ce que fait ce fichier :
--   1. `cle_bl(texte)` : LA règle de « même numéro de BL » (une seule fois, ici) : majuscules, mots d'en-tête retirés (BL, BON, DE, LIVRAISON, N°, NO, NUMERO), puis tout ce qui n'est
--      ni lettre ni chiffre, puis les zéros du début ; null s'il reste moins de 2 caractères ou aucun chiffre. « BL-000123 », « bl 123 » et « 123 » donnent « 123 » ; « 1230 » reste « 1230 ».
--   2. `bl_raison_texte(code)` : la phrase de chaque raison « – ⓘ » (une seule fois, ici : l'écran et l'assistant liront la même).
--   3. La table `achats_bl_lectures` (source, AJOUT SEUL) : ce qui a été lu sur chaque BL scanné. Origine `ia` (la lecture automatique, rôle robot_lecture) ou `personne` (saisie ou
--      remise de la valeur lue : écrites par la porte de la PR B, refusées ici tant que cette porte n'existe pas). La valeur lue par l'IA n'est jamais effacée.
--   4. La table `achats_bl_lectures_commencees` (source, AJOUT SEUL) : chaque essai de lecture commencé, rendu (« trop de demandes ») ou repris : verrou de reprise et compte du jour.
--   5. La table `achats_bl_reprises` (source, AJOUT SEUL) : les BL d'avant l'installation qu'une personne a demandé de reprendre (un lot à la fois).
--   6. `bl_lecture_depuis()` (date d'installation), `bl_reprise_preparer(lot, ecrire)` et la vue `v_bl_recus` (valeur courante de chaque BL : la dernière saisie d'une personne
--      postérieure à la dernière remise, sinon la dernière lecture de l'IA ; `numero_lu_ia` toujours rendu).
--   7. Registre, listes fermées, « par où », identifiant figé, mode d'emploi, droits, copie par espace.
-- QUI ÉCRIT : `robot_lecture` (voie robot:lecture) ajoute les lectures `ia` et les essais ; la porte (voie robot:routine) LIT seulement, pour trouver les BL à lire ; n8n (robot_reflets),
-- indicateurs et robot_courrier n'ont aucun droit. Aucun `security definer`, aucun `delete`, aucune modification.
-- PIÈGE DU REJEU : tout rejeu de 007 redonne des droits à `robot_reflets` et à `porte` : APRÈS TOUT REJEU DE 007, REJOUER 139. Rejouable (create … if not exists, create or replace,
-- déclencheurs « drop … if exists » puis création, droits recalculés) ; `bl_lecture_depuis()` n'est créée qu'une fois.
-- Retour arrière : scripts/139-revenir.sql (joué par le test 139). Prouvée par le test 139_bl_lectures.sql (et 14, 51, 56, 60).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.achats_bl_recus') is null or to_regclass('public.couts_ia') is null
     or not exists (select 1 from pg_attribute where attrelid = 'public.couts_ia'::regclass and attname = 'lecture_ref' and not attisdropped)
     or not exists (select 1 from pg_roles where rolname = 'robot_lecture') or not public.est_par_ou_valide('robot:routine') then
    raise exception '139 demande les migrations 057 (achats_bl_recus), 058 (rôle robot_lecture), 083 (voie robot:routine) et 105 (couts_ia.lecture_ref)';
  end if;
end $$;

-- Le verrou d'abord (la liste des tables du journal est refaite plus bas). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La clé d'un numéro de BL (la seule règle de « même numéro »)
create or replace function public.cle_bl(p_numero text) returns text
language sql immutable parallel safe as $$
  select case when char_length(k) >= 2 and k ~ '[0-9]' then k end
    from (select regexp_replace(regexp_replace(
                   regexp_replace(regexp_replace(
                     ' ' || upper(translate(coalesce(p_numero, ''), 'éèêëÉÈÊËº°', 'eeeeEEEE°°')) || ' ',
                     'N°', ' ', 'g'),
                     '(^|[^A-Z0-9])(BON|DE|LIVRAISON|BL|NO|NUM|NUMERO)(?=[^A-Z0-9]|$)', '\1 ', 'g'),
                   '^[^A-Z0-9]*(BL|BON)(?=[0-9])', ''),
                 '[^A-Z0-9]', '', 'g') as brut) b,
         lateral (select regexp_replace(b.brut, '^0+', '') as k) z
$$;
comment on function public.cle_bl(text) is 'La clé d''un numéro de BL (règle unique de « même numéro ») : mots d''en-tête, séparateurs et zéros du début retirés ; null si moins de 2 caractères ou aucun chiffre.';

-- ------------------------------------------------------------------ 2. Les listes fermées et les phrases des raisons
create or replace function public.liste_bl_lectures_origines() returns text[] language sql immutable parallel safe as $$ select array['ia', 'personne']::text[] $$;
create or replace function public.liste_bl_lectures_gestes() returns text[] language sql immutable parallel safe as $$ select array['lecture', 'saisie', 'remise']::text[] $$;
create or replace function public.liste_bl_lectures_etats() returns text[] language sql immutable parallel safe as $$ select array['lu', 'illisible', 'erreur']::text[] $$;
create or replace function public.liste_bl_lectures_raisons() returns text[] language sql immutable parallel safe as $$
  select array['pas_de_numero', 'numero_ambigu', 'document_illisible', 'type_non_lu', 'a_separer', 'document_trop_long', 'lecture_en_erreur']::text[] $$;
create or replace function public.liste_bl_essais_gestes() returns text[] language sql immutable parallel safe as $$ select array['commencee', 'rendue', 'reprise']::text[] $$;

-- Les phrases « – ⓘ » du rapprochement des BL (tableau B5 du brief), écrites UNE fois. `deja_lie` n'y est pas : sa phrase cite la facture (PR B).
create or replace function public.bl_raison_texte(p_code text) returns text
language sql immutable parallel safe as $$
  select case p_code
    when 'aucun_bl_cite' then 'Cette facture ne cite aucun bon de livraison.'
    when 'bons_non_surs' then 'La lecture des bons de cette facture n''est pas sûre : à vérifier sur la facture.'
    when 'pas_encore_recu' then 'Ce bon est cité sur la facture mais aucun BL scanné ne porte ce numéro.'
    when 'numero_non_lu' then 'Aucun numéro lisible sur ce BL scanné : saisis-le toi-même.'
    when 'pas_de_numero' then 'Aucun numéro de bon lisible sur ce document.'
    when 'numero_ambigu' then 'Plusieurs numéros possibles sur ce document.'
    when 'document_illisible' then 'Le document n''a pas pu être lu : flou ou page vide.'
    when 'type_non_lu' then 'Ce type de fichier (photo) n''est pas encore lu : saisis le numéro toi-même.'
    when 'a_separer' then 'Ce fichier contient plusieurs BL : à séparer à la main.'
    when 'document_trop_long' then 'Ce document a trop de pages pour être lu automatiquement.'
    when 'fournisseur_non_lu' then 'Le fournisseur n''a pas pu être lu sur ce BL.'
    when 'fournisseur_different' then 'Même numéro, mais le fournisseur du BL n''est pas celui de la facture.'
    when 'bl_posterieur' then 'Ce BL est daté après la facture : pas proposé.'
    when 'numero_change' then 'Le numéro a changé depuis la validation : à revoir.'
    when 'doublon_de_scan' then 'Ce BL a été scanné deux fois.'
    when 'lecture_en_cours' then 'La lecture de ce BL est en cours.'
    when 'lecture_en_erreur' then 'La lecture de ce BL a échoué. Réessaie.'
    when 'base_sans_bl' then 'Le rapprochement des BL n''est pas encore installé dans cette base.'
  end
$$;

-- ------------------------------------------------------------------ 3. La table des lectures (AJOUT SEUL)
create table if not exists public.achats_bl_lectures (
  id uuid primary key default gen_random_uuid(),
  bl_recu_id uuid not null,                                                       -- le BL scanné (lien plus bas, avec espace_id)
  ordre bigint generated always as identity,                                      -- ordre SÛR des lignes (la valeur courante en dépend)
  origine text not null,                                                          -- ia (lecture automatique) ou personne
  geste text not null,                                                            -- ia : lecture ; personne : saisie ou remise (la valeur lue par l'IA revient)
  numero text check (numero is null or (char_length(numero) between 1 and 80 and numero !~ '[\x00-\x1f\x7f]')),
  cle text generated always as (public.cle_bl(numero)) stored,                    -- calculée par la base, jamais écrite
  fournisseur text check (fournisseur is null or (char_length(fournisseur) between 1 and 160 and fournisseur !~ '[\x00-\x1f\x7f]')),
  siren text check (siren is null or siren ~ '^[0-9]{9}$'),
  date_bon date,
  etat text,                                                                      -- lu, illisible, erreur (vide pour une remise)
  raison text,                                                                    -- code court quand l'état n'est pas « lu »
  essai integer check (essai is null or essai between 1 and 3),                   -- ia seulement
  modele text check (modele is null or char_length(modele) between 1 and 120),    -- le modèle qui a répondu (vide : rien n'a été envoyé à l'IA)
  lecture_ref text check (lecture_ref is null or char_length(lecture_ref) between 1 and 120),   -- '<bl_recu_id>/<essai>' : le lien avec couts_ia.lecture_ref
  constraint achats_bl_lectures_origine_geste check (
    (origine = 'ia' and geste = 'lecture' and essai is not null and lecture_ref is not null)
    or (origine = 'personne' and geste in ('saisie', 'remise') and essai is null and modele is null and lecture_ref is null)),
  constraint achats_bl_lectures_etat_coherent check (
    case
      when geste = 'remise' then etat is null and raison is null and numero is null and fournisseur is null and siren is null and date_bon is null
      when geste = 'saisie' then etat = 'lu' and raison is null and public.cle_bl(numero) is not null
      when etat = 'lu' then raison is null and public.cle_bl(numero) is not null
      when etat in ('illisible', 'erreur') then raison is not null and numero is null
      else false
    end)
);
select public.poser_socle('achats_bl_lectures');
create index if not exists achats_bl_lectures_cle_idx on public.achats_bl_lectures (espace_id, cle) where cle is not null;
create index if not exists achats_bl_lectures_bl_idx on public.achats_bl_lectures (espace_id, bl_recu_id, ordre desc);
-- Une seule lecture automatique par BL et par essai (deux passages qui se croisent : le second est refusé par la base).
create unique index if not exists achats_bl_lectures_un_essai on public.achats_bl_lectures (espace_id, bl_recu_id, essai) where origine = 'ia';
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_lectures'::regclass and conname = 'achats_bl_lectures_bl_fk') then
    alter table public.achats_bl_lectures add constraint achats_bl_lectures_bl_fk foreign key (espace_id, bl_recu_id) references public.achats_bl_recus (espace_id, id);
  end if;
end $$;
drop trigger if exists achats_bl_lectures_ajout_seul on public.achats_bl_lectures;
create trigger achats_bl_lectures_ajout_seul before update on public.achats_bl_lectures for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 4. La table des essais (AJOUT SEUL)
create table if not exists public.achats_bl_lectures_commencees (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  bl_recu_id uuid not null,
  essai integer not null check (essai between 1 and 3),
  geste text not null,                                                            -- commencee, rendue (« trop de demandes » : l'essai ne compte pas), reprise (essai rendu repris)
  le timestamptz not null default clock_timestamp()                               -- l'heure RÉELLE (pas celle de la transaction) : sert aux délais entre deux essais
);
select public.poser_socle('achats_bl_lectures_commencees');
create unique index if not exists achats_bl_lectures_commencees_un_essai on public.achats_bl_lectures_commencees (espace_id, bl_recu_id, essai) where geste = 'commencee';
create index if not exists achats_bl_lectures_commencees_bl_idx on public.achats_bl_lectures_commencees (espace_id, bl_recu_id, ordre desc);
create index if not exists achats_bl_lectures_commencees_le_idx on public.achats_bl_lectures_commencees (espace_id, le);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_lectures_commencees'::regclass and conname = 'achats_bl_lectures_commencees_bl_fk') then
    alter table public.achats_bl_lectures_commencees add constraint achats_bl_lectures_commencees_bl_fk foreign key (espace_id, bl_recu_id) references public.achats_bl_recus (espace_id, id);
  end if;
end $$;
drop trigger if exists achats_bl_lectures_commencees_ajout_seul on public.achats_bl_lectures_commencees;
create trigger achats_bl_lectures_commencees_ajout_seul before update on public.achats_bl_lectures_commencees for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 5. La table des reprises de l'existant (AJOUT SEUL)
create table if not exists public.achats_bl_reprises (
  id uuid primary key default gen_random_uuid(),
  bl_recu_id uuid not null,
  lot uuid not null                                                               -- le lot de la demande (un appel de bl_reprise_preparer)
);
select public.poser_socle('achats_bl_reprises');
create unique index if not exists achats_bl_reprises_un on public.achats_bl_reprises (espace_id, bl_recu_id);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_reprises'::regclass and conname = 'achats_bl_reprises_bl_fk') then
    alter table public.achats_bl_reprises add constraint achats_bl_reprises_bl_fk foreign key (espace_id, bl_recu_id) references public.achats_bl_recus (espace_id, id);
  end if;
end $$;
drop trigger if exists achats_bl_reprises_ajout_seul on public.achats_bl_reprises;
create trigger achats_bl_reprises_ajout_seul before update on public.achats_bl_reprises for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 6. Les gardes d'écriture : QUI (rôle et voie)
create or replace function public.achats_bl_lectures_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if tg_table_name = 'achats_bl_reprises' then
    if coalesce(current_setting('app.bl_reprise_par_fonction', true), '') <> 'oui' then
      raise exception 'Reprise des BL : seulement par sa fonction (bl_reprise_preparer)' using errcode = 'P0001', detail = 'bl_voie_refusee';
    end if;
    return new;
  end if;
  if tg_table_name = 'achats_bl_lectures' then
    if to_jsonb(new) ->> 'origine' = 'personne' then
      -- Les gestes d'une personne (saisir, remettre la valeur lue) passent par la porte de la PR B, qui pose ce réglage local.
      if coalesce(current_setting('app.bl_par_fonction', true), '') <> 'oui' then
        raise exception 'Lecture des BL : une saisie passe par sa porte' using errcode = 'P0001', detail = 'bl_voie_refusee';
      end if;
      return new;
    end if;
  end if;
  if not (current_user = 'robot_lecture' and coalesce(current_setting('app.par_ou', true), '') = 'robot:lecture') then
    raise exception 'Lecture des BL : écriture réservée à la lecture automatique' using errcode = 'P0001', detail = 'bl_voie_refusee';
  end if;
  return new;
end $$;
drop trigger if exists achats_bl_lectures_garde on public.achats_bl_lectures;
create trigger achats_bl_lectures_garde before insert on public.achats_bl_lectures for each row execute function public.achats_bl_lectures_garde();
drop trigger if exists achats_bl_lectures_commencees_garde on public.achats_bl_lectures_commencees;
create trigger achats_bl_lectures_commencees_garde before insert on public.achats_bl_lectures_commencees for each row execute function public.achats_bl_lectures_garde();
drop trigger if exists achats_bl_reprises_garde on public.achats_bl_reprises;
create trigger achats_bl_reprises_garde before insert on public.achats_bl_reprises for each row execute function public.achats_bl_lectures_garde();

-- ------------------------------------------------------------------ 7. La date d'installation (créée UNE fois : un rejeu ne l'avance jamais)
do $$ begin
  if to_regprocedure('public.bl_lecture_depuis()') is null then
    execute format('create function public.bl_lecture_depuis() returns timestamptz language sql immutable parallel safe as %L',
                   format('select %L::timestamptz', clock_timestamp()));
  end if;
end $$;
comment on function public.bl_lecture_depuis() is 'L''heure de la première installation de 139 : seuls les BL rangés depuis sont lus d''office ; les plus anciens attendent une reprise demandée (bl_reprise_preparer).';

-- ------------------------------------------------------------------ 8. La reprise de l'existant, PAR LOTS (compte propriétaire seulement : aucun droit donné)
-- p_lot : 1 à 500 BL, les plus anciens d'abord ; p_ecrire faux = ESSAI À BLANC (rien n'est écrit). Rend { a_reprendre, lot, ecrit, cout_moyen_eur, cout_estime_eur, base_du_cout, texte }.
-- Le coût estimé est la moyenne des lectures déjà payées dans CETTE base et CET espace (d'abord celles des BL ; à défaut celles des factures, plus longues : estimation haute) ; aucune
-- lecture payée = coût inconnu (jamais un nombre inventé).
create or replace function public.bl_reprise_preparer(p_lot integer, p_ecrire boolean default false) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_espace text := public.espace_obligatoire(); v_total integer; v_n integer; v_moyen numeric; v_base text; v_lot uuid := gen_random_uuid(); v_estime numeric;
begin
  if p_lot is null or p_lot < 1 or p_lot > 500 then
    raise exception 'Reprise des BL : un lot fait de 1 à 500 BL' using errcode = 'P0001', detail = 'bl_lot_invalide';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('bl_reprise:' || v_espace, 0));
  create temp table if not exists bl_reprise_choix (id uuid) on commit drop;
  delete from bl_reprise_choix;
  select count(*)::int into v_total
    from public.achats_bl_recus b
   where b.espace_id = v_espace and b.cree_le < public.bl_lecture_depuis()
     and not exists (select 1 from public.achats_bl_reprises r where r.espace_id = v_espace and r.bl_recu_id = b.id)
     and not exists (select 1 from public.achats_bl_lectures l where l.espace_id = v_espace and l.bl_recu_id = b.id);
  insert into bl_reprise_choix
  select b.id from public.achats_bl_recus b
   where b.espace_id = v_espace and b.cree_le < public.bl_lecture_depuis()
     and not exists (select 1 from public.achats_bl_reprises r where r.espace_id = v_espace and r.bl_recu_id = b.id)
     and not exists (select 1 from public.achats_bl_lectures l where l.espace_id = v_espace and l.bl_recu_id = b.id)
   order by b.recu_le, b.id limit p_lot;
  get diagnostics v_n = row_count;
  select avg(s), 'lectures de BL déjà payées' into v_moyen, v_base from (
    select sum(c.cout_eur) s from public.couts_ia c where c.espace_id = v_espace and c.workflow = 'lecture-bl' and c.lecture_ref is not null and c.cout_eur is not null group by c.lecture_ref) x
   having count(*) > 0;
  if v_moyen is null then
    select avg(s), 'lectures de factures déjà payées (estimation haute)' into v_moyen, v_base from (
      select sum(c.cout_eur) s from public.couts_ia c where c.espace_id = v_espace and c.workflow = 'lecture-factures' and c.lecture_ref is not null and c.cout_eur is not null group by c.lecture_ref) x
     having count(*) > 0;
  end if;
  v_estime := case when v_moyen is null then null else round(v_moyen * v_n, 4) end;
  if p_ecrire and v_n > 0 then
    perform set_config('app.bl_reprise_par_fonction', 'oui', true);
    insert into public.achats_bl_reprises (bl_recu_id, lot) select id, v_lot from bl_reprise_choix;
    perform set_config('app.bl_reprise_par_fonction', '', true);
  end if;
  return jsonb_build_object('a_reprendre', v_total, 'lot', v_n, 'ecrit', p_ecrire and v_n > 0, 'lot_id', case when p_ecrire and v_n > 0 then v_lot end,
    'cout_moyen_eur', round(v_moyen, 6), 'cout_estime_eur', v_estime, 'base_du_cout', v_base,
    'texte', format('%s BL d''avant l''installation restent à lire ; ce lot en prend %s. Coût estimé : %s.', v_total, v_n,
      case when v_estime is null then 'inconnu (aucune lecture déjà payée dans cette base)' else 'environ ' || replace(to_char(v_estime, 'FM999990.0000'), '.', ',') || ' €' end)
      || case when p_ecrire then '' else ' Essai à blanc : rien n''est écrit.' end);
end $$;

-- ------------------------------------------------------------------ 9. La vue : la valeur courante de chaque BL scanné (aucun code ne la lit encore ; la PR B la branchera sur ses portes)
create or replace view public.v_bl_recus with (security_invoker = true) as
select b.id as bl_recu_id, b.recu_le, b.nom_fichier, b.type_mime, b.fichier_path,
       c.numero, c.cle, c.fournisseur, c.siren, c.date_bon,
       c.etat, c.raison, public.bl_raison_texte(c.raison) as raison_texte,
       c.origine as numero_origine, ia.numero as numero_lu_ia, ia.etat as etat_lu_ia, ia.raison as raison_lu_ia,
       c.cree_le as lu_le, c.cree_par as lu_par, c.ordre as ordre_vu
  from public.achats_bl_recus b
  left join lateral (select max(r.ordre) as o from public.achats_bl_lectures r
                      where r.espace_id = b.espace_id and r.bl_recu_id = b.id and r.origine = 'personne' and r.geste = 'remise') rm on true
  left join lateral (select p.id from public.achats_bl_lectures p
                      where p.espace_id = b.espace_id and p.bl_recu_id = b.id and p.origine = 'personne' and p.geste = 'saisie' and p.ordre > coalesce(rm.o, 0)
                      order by p.ordre desc limit 1) ps on true
  left join lateral (select i.id, i.numero, i.etat, i.raison from public.achats_bl_lectures i
                      where i.espace_id = b.espace_id and i.bl_recu_id = b.id and i.origine = 'ia' order by i.ordre desc limit 1) ia on true
  left join public.achats_bl_lectures c on c.espace_id = b.espace_id and c.id = coalesce(ps.id, ia.id);

-- ------------------------------------------------------------------ 10. Registre, listes fermées, « par où », identifiant figé, mode d'emploi
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('achats_bl_lectures', 'source', null, null, false,
   'Ce qui a été lu sur chaque bon de livraison scanné : numéro, fournisseur, SIREN, date, ou la raison pour laquelle rien n''a pu être lu. Lu par l''IA, ou écrit par une personne par-dessus (la lecture de l''IA reste). Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie ; une seule lecture automatique par BL et par essai (index).'),
  ('achats_bl_lectures_commencees', 'source', null, null, false,
   'Chaque essai de lecture automatique d''un bon de livraison scanné : commencé, rendu (trop de demandes) ou repris, avec son heure. Trois essais au plus. Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie ; un seul « commencé » par BL et par essai (index).'),
  ('achats_bl_reprises', 'source', null, null, false,
   'Les bons de livraison reçus avant l''installation de la lecture qu''une personne a demandé de faire lire, par lots. Ajout seul.',
   'Ajout seul : un BL n''est demandé qu''une fois (index unique sur le BL).')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier, archive_le = null;

select public.poser_listes_socle('achats_bl_lectures');
select public.poser_listes_socle('achats_bl_lectures_commencees');
select public.poser_listes_socle('achats_bl_reprises');
select public.poser_contrainte_liste('achats_bl_lectures', 'achats_bl_lectures_origine_liste', 'origine = any (public.liste_bl_lectures_origines())');
select public.poser_contrainte_liste('achats_bl_lectures', 'achats_bl_lectures_geste_liste', 'geste = any (public.liste_bl_lectures_gestes())');
select public.poser_contrainte_liste('achats_bl_lectures', 'achats_bl_lectures_etat_liste', 'etat is null or etat = any (public.liste_bl_lectures_etats())');
select public.poser_contrainte_liste('achats_bl_lectures', 'achats_bl_lectures_raison_liste', 'raison is null or raison = any (public.liste_bl_lectures_raisons())');
select public.poser_contrainte_liste('achats_bl_lectures_commencees', 'achats_bl_lectures_commencees_geste_liste', 'geste = any (public.liste_bl_essais_gestes())');
select public.poser_liste_tables_journal();
select public.poser_par_ou('achats_bl_lectures');
select public.poser_par_ou('achats_bl_lectures_commencees');
select public.poser_par_ou('achats_bl_reprises');
select public.poser_id_fige('achats_bl_lectures');
select public.poser_id_fige('achats_bl_lectures_commencees');
select public.poser_id_fige('achats_bl_reprises');

select public.remplir_mode_emploi();
-- Réinstallation après un retour arrière (139-revenir.sql archive ces lignes, il ne les supprime jamais) : elles redeviennent actives.
update public.mode_emploi_objets set archive_le = null where objet in ('achats_bl_lectures', 'achats_bl_lectures_commencees', 'achats_bl_reprises') and archive_le is not null;
update public.mode_emploi_champs set archive_le = null where objet in ('achats_bl_lectures', 'achats_bl_lectures_commencees', 'achats_bl_reprises') and archive_le is not null;
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'La lecture des bons de livraison s''écrit toute seule, quand un BL scanné arrive par le Courrier ; le numéro se corrige à la main depuis la fiche de la facture.'
 where objet = 'achats_bl_lectures';
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Les essais de lecture des bons de livraison s''écrivent tout seuls.'
 where objet = 'achats_bl_lectures_commencees';
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'La reprise des bons de livraison reçus avant l''installation se demande par lots, par l''administrateur de la base.'
 where objet = 'achats_bl_reprises';
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'Une lecture ne change jamais : une correction est une ligne de plus, la lecture de l''IA reste.'
 where objet = 'achats_bl_lectures' and champ in ('bl_recu_id', 'origine', 'geste', 'numero', 'cle', 'fournisseur', 'siren', 'date_bon', 'etat', 'raison', 'essai', 'modele', 'lecture_ref');
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true, phrase_cadenas = 'Un essai noté ne change jamais.'
 where objet = 'achats_bl_lectures_commencees' and champ in ('bl_recu_id', 'essai', 'geste', 'le');
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true, phrase_cadenas = 'Une demande de reprise ne change jamais.'
 where objet = 'achats_bl_reprises' and champ in ('bl_recu_id', 'lot');
select public.structure_fin();

-- ------------------------------------------------------------------ 11. DROITS (rien ne se déduit de 007 : tout est retiré puis donné un par un)
revoke all on public.achats_bl_lectures, public.achats_bl_lectures_commencees, public.achats_bl_reprises, public.v_bl_recus
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
-- porte (voie robot:routine) : LIT seulement, pour trouver les BL à lire. Aucun ajout : les gestes d'une personne viendront avec la PR B.
grant select on public.achats_bl_lectures, public.achats_bl_lectures_commencees, public.achats_bl_reprises to porte;
-- La vue aussi (le test 02 exige que la porte lise toute vue, pour prouver qu'elle reste dans son espace). Aucun code du serveur ne la lit encore : la PR B la branchera.
grant select on public.v_bl_recus to porte;
-- robot_lecture : lit et ajoute les lectures et les essais, colonne par colonne (jamais la mise à jour ni la suppression).
grant select on public.achats_bl_lectures, public.achats_bl_lectures_commencees to robot_lecture;
grant insert (bl_recu_id, origine, geste, numero, fournisseur, siren, date_bon, etat, raison, essai, modele, lecture_ref) on public.achats_bl_lectures to robot_lecture;
grant insert (bl_recu_id, essai, geste) on public.achats_bl_lectures_commencees to robot_lecture;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('cle_bl', 'bl_raison_texte', 'bl_lecture_depuis', 'bl_reprise_preparer', 'achats_bl_lectures_garde', 'liste_bl_lectures_origines', 'liste_bl_lectures_gestes',
                                'liste_bl_lectures_etats', 'liste_bl_lectures_raisons', 'liste_bl_essais_gestes') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f.sig);
    if f.proname like 'liste_bl_%' then
      -- appelées par les contraintes à chaque ajout ; robot_reflets les reçoit aussi, comme toutes les listes fermées (test 11), sans aucun droit sur les tables
      execute format('grant execute on function %s to porte, robot_reflets, robot_lecture', f.sig);
    elsif f.proname = 'cle_bl' then
      execute format('grant execute on function %s to porte, robot_lecture', f.sig);   -- appelée par la colonne calculée à chaque ajout
    elsif f.proname in ('bl_raison_texte', 'bl_lecture_depuis') then
      execute format('grant execute on function %s to porte', f.sig);                  -- la liste « à lire » (porte) ; robot_lecture n'en a pas besoin
    end if;
    -- bl_reprise_preparer : AUCUN droit (compte propriétaire seulement) ; achats_bl_lectures_garde : déclencheur, aucun droit nécessaire.
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
