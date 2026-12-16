-- 105 : l'HISTORIQUE d'une facture (PR « brique A » de la spec des factures, 15/12/2026) : l'arrivée, chaque lecture (jour, heure, modèle d'IA, par notre code ou complétée par l'IA,
-- lue ou en échec avec sa raison, coût en euros) et le total d'argent. Lecture seule : aucune écriture nouvelle, aucune ligne existante réécrite.
-- PLAN : PAS ENCORE INSTALLÉE. Complétée le 16/12/2026 (avant toute installation) : le genre « relecture_identite » de la migration 111 (sinon un scan « relecture:identite » s'afficherait comme une lecture complète). Installation SEULE, par son fichier, sur une base qui a 001 et 007 (socle), 003, 004, 013 (mode d'emploi), 050, 054 (robot_courrier) et 058 (robot_lecture). Elle NE demande NI 069, NI 070, NI 089, NI 091 à 093
-- (les branches qui lisent « relecture:fond » ou « relecture:facture » marchent sans aucune ligne). Sauvegarde avant, répétition à blanc, une transaction, accord de Jérôme, chaque espace.
-- APRÈS UN REJEU DE 007 (droits des robots), REJOUER 105 : 007 redonne select sur les deux vues à n8n et aux indicateurs, et execute sur la fonction repère à n8n et aux indicateurs ; les « revoke » de 105 le reprennent.
--
-- Ce que fait ce fichier :
--   1. Une colonne de lien sur couts_ia : lecture_ref (text, vide permis, longueur 120 au plus, AUCUNE contrainte de forme). Elle porte la source_ref du scan de lecture que cet appel a servi à produire
--      (« <scan d'arrivée>/<essai> » pour notre moteur, « <facture>/fond-<n> » pour la relecture à fond). AJOUT SEUL : les lignes déjà rangées restent sans lien (elles comptent dans le total, « non reliées »).
--      Index partiel (espace_id, lecture_ref). robot_lecture garde son droit d'ajout sur toute la table (058) : la colonne neuve en fait partie.
--   2. Le repère historique_facture() (sans argument, rend vrai) : sa seule présence dit au serveur que la colonne et les vues sont installées (même principe que relecture_fond(), 089).
--   3. La vue v_historique_facture (security_invoker) : une ligne par événement d'une facture (arrivée, lecture, relecture à fond, relecture par notre code, essai payé sans résultat).
--   4. La vue v_historique_facture_total (security_invoker) : l'ARGENT seulement, une ligne par facture qui a au moins une ligne de coût (notre moteur : clé = identifiant de la facture ;
--      ancien circuit : clé = message du courriel de la facture). Une ligne de coût n'est jamais comptée deux fois (sa clé est l'un OU l'autre).
--   5. Les droits : porte lit les deux vues et exécute le repère ; robot_lecture exécute le repère ; n8n (robot_reflets), indicateurs, robot_courrier, robot_lecture : AUCUN droit sur les vues.
--      Aucun droit par colonnes : porte a déjà select sur couts_ia et factures_scans en entier (007 ; contrôlé par le test 105, jamais donné ici).
-- Calculs : sommes, comptes, regroupements, jointures par égalité, UNE anti-jointure (les appels payés sans lecture en face), un motif sur source_ref (document suivant d'un PDF). Rien de plus.
-- Ce que 105 NE change PAS : v_cout_ia_par_facture et v_td_ia_appels (et ses vues filles) gardent leur jointure par le message du courriel (lues par un outil extérieur ; à corriger avec Jérôme, .github/A-FAIRE.md).
-- Le contrôle d'avant lecture du serveur (un petit appel qui vérifie la clé) n'est rattaché à aucune facture : il garde lecture_ref vide et n'entre dans aucun historique.
-- Toutes les fonctions de ce fichier sont volatiles ou immuables, jamais « security definer ». Rejouable (deux fois de suite sans erreur).
-- Retour arrière : scripts/105-revenir.sql (retire seulement les droits de porte sur les deux vues et le repère ; ne retire ni la colonne, ni les vues, ni aucune ligne).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.couts_ia') is null or to_regclass('public.factures_scans') is null or to_regclass('public.factures_identite') is null
     or to_regprocedure('public.remplir_mode_emploi()') is null or to_regprocedure('public.structure_debut()') is null or to_regprocedure('public.structure_fin()') is null
     or to_regprocedure('public.preparer_espaces()') is null
     or not exists (select 1 from pg_roles where rolname = 'porte') or not exists (select 1 from pg_roles where rolname = 'robot_courrier')
     or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '105 demande les migrations 001 et 007 (socle), 003 (couts_ia), 004 (factures), 013 (mode d''emploi), 050 (espaces) et les rôles robot_courrier (054) et robot_lecture (058)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La colonne de lien (ajout seul : aucune ligne existante n'est réécrite)
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  alter table public.couts_ia add column if not exists lecture_ref text;
  alter table public.couts_ia drop constraint if exists couts_ia_lecture_ref_longueur;
  alter table public.couts_ia add constraint couts_ia_lecture_ref_longueur check (lecture_ref is null or char_length(lecture_ref) <= 120);
end $$;
comment on column public.couts_ia.lecture_ref is 'La référence (source_ref) du scan de lecture que cet appel a servi à produire. Vide : appel d''avant 105, contrôle d''avant lecture, autre workflow.';
create index if not exists couts_ia_lecture_ref_idx on public.couts_ia (espace_id, lecture_ref) where lecture_ref is not null;

-- ------------------------------------------------------------------ 2. Le repère lu par le serveur
create or replace function public.historique_facture() returns boolean language sql immutable parallel safe as $$ select true $$;
comment on function public.historique_facture() is 'Repère : la base porte l''historique des factures (105). Le serveur teste sa présence (to_regprocedure) avant d''écrire couts_ia.lecture_ref.';

-- ------------------------------------------------------------------ 3. Les événements d'une facture
-- genre (liste prévue pour grandir : les briques suivantes ajouteront les leurs par une autre migration) : arrivee, lecture, relecture_fond, relecture_code, relecture_identite (111), essai_sans_resultat.
-- resultat : lecture → echec | par_code | code_et_ia | lue ; relecture_fond → lue ; relecture_identite → lue ; relecture_code → par_code ;
-- essai_sans_resultat → sans_resultat (lecture) | sans_resultat_fond (relecture à fond) | sans_resultat_identite (relecture d'identité, 111).
-- chemin (arrivée seulement) : depot (ajout direct : écran ou assistant), courriel (Courrier, ou ancien circuit avec un message), sinon vide.
-- cout_relie : vrai quand le coût de CETTE ligne est connu lecture par lecture (lignes liées ; lecture par code d'une facture sans AUCUNE ligne de coût ; relecture par notre code) ; faux sinon.
-- rang : l'ordre d'une même facture, du plus ancien (1) au plus récent ; à égalité d'heure, l'arrivée d'abord, puis l'identifiant. Trier par « quand desc, rang desc ».
create or replace view public.v_historique_facture with (security_invoker = true) as
select e.espace_id, e.facture_id, e.quand, e.genre, e.chemin, e.modeles, e.resultat, e.raison, e.cout_eur, e.nb_appels, e.nb_appels_sans_cout, e.cout_relie, e.document_suivant,
       row_number() over (partition by e.espace_id, e.facture_id order by e.quand, case when e.genre = 'arrivee' then 0 else 1 end, e.cle)::integer as rang
  from (
  -- Branche 1 : l'arrivée, une par facture.
  select i.espace_id, i.id as facture_id, coalesce(a.cree_le, i.cree_le) as quand, 'arrivee'::text as genre,
         case when a.source_ref like '00000000-0000-0000-0000-000000000000/%' then 'depot'
              when a.id is not null or m.message is not null then 'courriel' end::text as chemin,
         null::text[] as modeles, null::text as resultat, null::text as raison, null::numeric as cout_eur, 0::integer as nb_appels, 0::integer as nb_appels_sans_cout,
         true as cout_relie, false as document_suivant, i.id::text as cle
    from public.factures_identite i
    left join lateral (
      select s.id, s.cree_le, s.source_ref from public.factures_scans s
       where s.espace_id = i.espace_id and s.facture_id = i.id and s.source_nom = 'courriel:courrier' order by s.rang limit 1) a on true
    left join lateral (
      select s.email_message_id as message from public.factures_scans s
       where s.espace_id = i.espace_id and s.facture_id = i.id and nullif(btrim(coalesce(s.email_message_id, '')), '') is not null order by s.rang desc limit 1) m on true
  union all
  -- Branche 2 : les lectures (tout scan de la facture qui n'est pas l'arrivée ; les échecs comptent).
  select s.espace_id, s.facture_id, s.cree_le,
         case s.source_nom when 'relecture:fond' then 'relecture_fond' when 'relecture:facture' then 'relecture_code' when 'relecture:identite' then 'relecture_identite' else 'lecture' end,
         null::text,
         c.modeles,
         case when s.source_nom = 'relecture:facture' then 'par_code'
              when s.source_nom in ('relecture:fond', 'relecture:identite') then 'lue'
              when s.extraction_erreur is not null then 'echec'
              when s.extraction ->> 'lecture' in ('code', 'xml') and c.nb = 0 then 'par_code'
              when s.extraction ->> 'lecture' in ('code', 'xml') then 'code_et_ia'
              else 'lue' end,
         case when s.source_nom in ('relecture:fond', 'relecture:facture', 'relecture:identite') then null else s.extraction_erreur end,
         case when s.source_nom = 'relecture:facture' then 0::numeric
              when c.nb > 0 then c.somme
              when s.extraction_erreur is null and s.extraction ->> 'lecture' in ('code', 'xml') and not f.a_des_couts then 0::numeric end,
         c.nb, c.nb_sans,
         coalesce(s.source_nom = 'relecture:facture' or c.nb > 0
          or (s.source_nom is distinct from 'relecture:fond' and s.source_nom is distinct from 'relecture:facture' and s.source_nom is distinct from 'relecture:identite' and s.extraction_erreur is null and s.extraction ->> 'lecture' in ('code', 'xml') and not f.a_des_couts), false),
         coalesce(s.source_ref ~ '^[0-9a-f-]{36}/[0-9]+/[0-9]+$', false),
         s.id::text
    from public.factures_scans s
    cross join lateral (
      select coalesce(count(*), 0)::integer as nb, coalesce(count(*) filter (where x.cout_eur is null), 0)::integer as nb_sans, sum(x.cout_eur) as somme,
             array_agg(x.modele order by x.copie_le, x.cree_le, x.id) filter (where x.modele is not null) as modeles
        from public.couts_ia x
       where x.espace_id = s.espace_id and x.cle_fiche = s.facture_id::text and x.lecture_ref = s.source_ref) c
    cross join lateral (
      select exists (select 1 from public.couts_ia y where y.espace_id = s.espace_id and y.cle_fiche = s.facture_id::text) as a_des_couts) f
   where s.facture_id is not null and s.source_nom is distinct from 'courriel:courrier'
  union all
  -- Branche 3 : les appels payés dont la lecture n'a laissé aucun scan (lecture interrompue puis refaite, relecture à fond refusée) : une ligne par lien. L'argent dépensé ne disparaît jamais.
  select i.espace_id, i.id, min(x.cree_le), 'essai_sans_resultat',
         null::text,
         array_agg(x.modele order by x.copie_le, x.cree_le, x.id) filter (where x.modele is not null),
         case when bool_or(x.workflow = 'relecture-fond') then 'sans_resultat_fond' when bool_or(x.workflow = 'relecture-identite') then 'sans_resultat_identite' else 'sans_resultat' end,
         null::text,
         sum(x.cout_eur), count(*)::integer, (count(*) filter (where x.cout_eur is null))::integer,
         true, false, x.lecture_ref
    from public.couts_ia x
    join public.factures_identite i on i.espace_id = x.espace_id and i.id::text = x.cle_fiche
   where x.lecture_ref is not null
     and not exists (select 1 from public.factures_scans s where s.espace_id = x.espace_id and s.facture_id = i.id and s.source_ref = x.lecture_ref)
   group by i.espace_id, i.id, x.lecture_ref
  ) e;
comment on view public.v_historique_facture is 'L''historique d''une facture : arrivée, lectures (modèle, résultat, raison, coût), essais payés sans résultat (105). Toujours lue avec facture_id ; trier par quand desc, rang desc.';

-- ------------------------------------------------------------------ 4. L'argent d'une facture (une ligne par facture qui a au moins une ligne de coût)
-- cout_eur : la somme connue ; nb_appels / nb_appels_sans_cout ; cout_non_relie_eur : les lignes sans lecture_ref (anciennes lectures, ancien circuit) ; cout_ancien_circuit_eur : les lignes rangées
-- par le message du courriel ; nb_factures_meme_courriel : les factures qui portent ce message (vide sans message). Un coût de message partagé est montré TEL QUEL sur chaque facture (pas divisé).
create or replace view public.v_historique_facture_total with (security_invoker = true) as
select i.espace_id, i.id as facture_id,
       sum(x.cout_eur) as cout_eur,
       count(*)::integer as nb_appels,
       (count(*) filter (where x.cout_eur is null))::integer as nb_appels_sans_cout,
       coalesce(sum(x.cout_eur) filter (where x.lecture_ref is null), 0) as cout_non_relie_eur,
       coalesce(sum(x.cout_eur) filter (where x.ancien), 0) as cout_ancien_circuit_eur,
       case when m.message is null then null
            else (select count(distinct s.facture_id) from public.factures_scans s where s.espace_id = i.espace_id and s.email_message_id = m.message and s.facture_id is not null) end::integer
         as nb_factures_meme_courriel
  from public.factures_identite i
  left join lateral (
    select s.email_message_id as message from public.factures_scans s
     where s.espace_id = i.espace_id and s.facture_id = i.id and nullif(btrim(coalesce(s.email_message_id, '')), '') is not null order by s.rang desc limit 1) m on true
  join lateral (
    select c.cout_eur, c.lecture_ref, false as ancien from public.couts_ia c where c.espace_id = i.espace_id and c.cle_fiche = i.id::text
    union all
    select c.cout_eur, null::text, true from public.couts_ia c where m.message is not null and c.espace_id = i.espace_id and c.cle_fiche = m.message
  ) x on true
 group by i.espace_id, i.id, m.message;
comment on view public.v_historique_facture_total is 'L''argent de l''IA d''une facture (105) : notre moteur (clé = facture) et l''ancien circuit (clé = message du courriel), additionnés sans double compte. Toujours lue avec facture_id.';

-- ------------------------------------------------------------------ 5. Les droits, rôle par rôle (007 redonne tout à n8n et aux indicateurs : ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.v_historique_facture, public.v_historique_facture_total from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_historique_facture, public.v_historique_facture_total to porte;
revoke all on function public.historique_facture() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.historique_facture() to porte, robot_lecture;

-- ------------------------------------------------------------------ 6. Le mode d'emploi (la colonne neuve), puis la copie dans chaque espace (050)
select public.structure_debut();
select public.remplir_mode_emploi();
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
