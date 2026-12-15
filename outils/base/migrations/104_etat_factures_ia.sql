-- 104 : l'ÉTAT d'une facture calculé d'après ses cases (moteur de règles « étoile IA », PR R1 ; aucun écran, aucune validation automatique : R3 et R2 viendront ensuite).
-- PLAN : pas encore appliquée. À installer APRÈS 088 (réglage de l'IA), avec l'accord de Jérôme (sauvegarde avant, répétition à blanc, base d'essai puis base de production,
-- chaque espace). Aucune ligne existante n'est lue pour être réécrite : trois tables neuves en AJOUT SEUL, deux vues, des fonctions, un déclencheur différé sur les décisions.
--
-- Ce que fait ce fichier :
--   1. `propositions_ia` : la PROVENANCE de chaque case d'une facture (agence, chantier, plus BL quand le module Rapprochement BL est actif) : ce que l'IA propose (`valeur_proposee`,
--      nulle = aucune proposition), le réglage lu à la création de la ligne (`mode_lu`), le déclencheur, la raison d'une pause. Les lignes d'une facture sont ses CASES ATTENDUES,
--      FIGÉES à leur création (`assurer_cases_facture`) : une case ajoutée plus tard ne compte que pour les factures arrivées après. Cadenas : aucune nouvelle ligne pour une case
--      déjà validée (une proposition n'est jamais recalculée après la première validation).
--   2. `validations_ia` : la décision sur une case (`valeur_retenue`, « aucun » compris), son origine (`ia_auto` réservé au robot:regles, `ia_validee`, `personne`) et `juste`.
--      Changer la valeur ensuite ajoute une ligne : la valeur courante est la dernière ; la valeur proposée par l'IA reste en base, jamais écrasée.
--   3. `marques_traitee_ia` : l'état « Traitée » des ANCIENNES factures déjà acceptées, posé seulement par l'ordre en bloc de Jérôme (lot annulable) ; jamais lancé par cette migration.
--   4. Deux vues simples (des comptages) : `factures_cases_ia` (une ligne par facture et par case attendue) et `factures_etat_ia` (par facture : statut, cases attendues,
--      cases décidées, marquée « Traitée »). Le mot affiché (À traiter, En cours, Traitée, Rejetée) est tiré de ces nombres par UNE fonction JavaScript partagée (etat-ia.js).
--   5. Le report du chantier validé : à l'ACCEPTATION d'une facture (decider_facture, inchangée), dans la MÊME transaction (déclencheur différé au commit), le chantier validé
--      dans validations_ia est posé sur la facture par relier_facture_chantier (005, inchangée). Avant l'acceptation, rien n'est écrit dans l'identité de la facture.
-- Règles du calcul (décisions R1 du 13/12/2026) :
--   - une case est DÉCIDÉE si elle a une validation faite depuis la dernière réouverture de la facture (« aucun chantier » et « Aucun BL » compris), ou si la facture est acceptée
--     (agence et chantier : la décision de la personne, lue dans factures_decisions, jamais recopiée) ;
--   - rouvrir une facture (068) remet ses cases « à valider » avec leur dernière valeur, sans rien effacer ; relire une facture (070, 072) ne recalcule pas une case déjà validée.
-- Table neuve : TOUS les gestes (poser_socle, registre, listes du socle, liste des tables du journal sous verrou, par où, identifiant figé, déclencheur ajout_seul, droits, mode d'emploi).
-- Aucune fonction « security definer ». Rejouable. Retour arrière : scripts/104-revenir.sql (aucune ligne n'est effacée).
-- ATTENTION APRÈS UN REJEU DE 007 : elle redonne des droits aux rôles de n8n et des indicateurs sur toutes les tables ; rejouer 104 ensuite (ses « revoke » les retirent), puis vérifier.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.reglages_ia') is null or not ('robot:regles' = any (public.acteurs_sans_personne()))
     or to_regclass('public.v_factures_test') is null or to_regprocedure('public.relier_facture_chantier(uuid, uuid, text, uuid)') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '104 demande les migrations 088 (reglages_ia, robot:regles), 036 (factures de test), 005 et les rôles robot_courrier (054) et robot_lecture (058)';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 0. Le module Rapprochement BL est-il actif ? (faux tant qu'il n'est pas installé)
-- Créée SEULEMENT si elle n'existe pas : la migration du module BL la remplacera ; un rejeu de 104 ne doit jamais la remettre à faux.
do $$ begin
  if to_regprocedure('public.module_bl_actif()') is null then
    execute 'create function public.module_bl_actif() returns boolean language sql stable parallel safe as $f$ select false $f$';
  end if;
end $$;
comment on function public.module_bl_actif() is 'Vrai quand le module Rapprochement BL est actif dans la base (la case BL devient attendue pour les factures arrivées APRÈS). Faux tant que le module n''est pas installé.';

-- Le statut d'une facture (même règle que la vue factures : la dernière décision fait le statut).
create or replace function public.statut_facture_ia(p_facture_id uuid) returns text
language sql stable
set search_path = public, pg_temp as $$
  select case (select d.decision from public.factures_decisions d where d.facture_id = p_facture_id order by d.rang desc limit 1)
           when 'accepter' then 'acceptee' when 'refuser' then 'refusee' else 'a_valider' end
$$;

-- Le fournisseur d'une facture : celui de son agence, sinon celui de sa fiche, sinon celui du SIREN lu (une facture qui arrive n'a souvent que le SIREN).
create or replace function public.fournisseur_facture_ia(p_facture_id uuid) returns uuid
language sql stable
set search_path = public, pg_temp as $$
  select coalesce(e.fournisseur_id, i.fournisseur_id, (select f.id from public.fournisseurs f where f.siren = i.fournisseur_siren and i.fournisseur_siren is not null order by f.id limit 1))
    from public.factures_identite i left join public.etablissements_fournisseur e on e.id = i.etablissement_id
   where i.id = p_facture_id
$$;

-- ------------------------------------------------------------------ 1. propositions_ia
create table if not exists public.propositions_ia (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,          -- ordre SÛR : la dernière proposition d'une case fait foi
  module text not null,                               -- liste fermée : achatsfactures
  case_code text not null,                            -- liste fermée par module : agence, chantier, bl
  objet_type text not null,                           -- liste fermée : facture
  objet_cle text not null,                            -- l'identifiant de l'objet (texte borné ; pour une facture, son uuid)
  valeur_proposee text,                               -- ce que l'IA propose (nul = aucune proposition)
  mode_lu text not null,                              -- le réglage de l'IA lu à la création de la ligne (auto, manuel, sans_ia)
  declencheur text not null,                          -- arrivee, rattrapage, lecture, relecture
  pause_raison text                                   -- la raison d'une pause, en mots simples (nulle sans pause)
);
select public.poser_socle('propositions_ia');
comment on table public.propositions_ia is 'La provenance de chaque case d''une facture (agence, chantier, BL) : ce que l''IA propose, le réglage lu, le déclencheur, la raison d''une pause. Les lignes d''une facture sont ses cases attendues, figées à leur création. Ajout seul ; aucune ligne de plus pour une case déjà validée.';
comment on column public.propositions_ia.ordre is 'Ordre sûr (identité de la base) : la dernière proposition d''une case fait foi.';
comment on column public.propositions_ia.module is 'Le module concerné, d''une liste fermée (achatsfactures).';
comment on column public.propositions_ia.case_code is 'La case, d''une liste fermée par module (achatsfactures : agence, chantier, bl).';
comment on column public.propositions_ia.objet_type is 'Le genre d''objet, d''une liste fermée (facture).';
comment on column public.propositions_ia.objet_cle is 'L''identifiant de l''objet (pour une facture : son uuid, en texte).';
comment on column public.propositions_ia.valeur_proposee is 'Ce que l''IA propose (identifiant ou « aucun ») ; vide = aucune proposition.';
comment on column public.propositions_ia.mode_lu is 'Le réglage de l''IA du fournisseur pour cette case, lu à la création de la ligne (auto, manuel, sans_ia).';
comment on column public.propositions_ia.declencheur is 'Ce qui a créé la ligne : arrivee, rattrapage, lecture, relecture.';
comment on column public.propositions_ia.pause_raison is 'Pourquoi la validation automatique est en pause pour cette facture, en mots simples ; vide sans pause.';

select public.poser_contrainte_liste('propositions_ia', 'propositions_ia_module_liste', 'module = any (array[''achatsfactures''])');
select public.poser_contrainte_liste('propositions_ia', 'propositions_ia_case_liste', '(module = ''achatsfactures'' and case_code = any (array[''agence'', ''chantier'', ''bl'']))');
select public.poser_contrainte_liste('propositions_ia', 'propositions_ia_objet_type_liste', 'objet_type = any (array[''facture''])');
select public.poser_contrainte_liste('propositions_ia', 'propositions_ia_objet_cle_liste',
  'char_length(objet_cle) >= 1 and char_length(objet_cle) <= 80 and (objet_type <> ''facture'' or objet_cle ~ ''^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'')');
select public.poser_contrainte_liste('propositions_ia', 'propositions_ia_valeur_liste',
  'valeur_proposee is null or (char_length(valeur_proposee) >= 1 and char_length(valeur_proposee) <= 80 and valeur_proposee = btrim(valeur_proposee) and valeur_proposee !~ ''[[:cntrl:]]'')');
select public.poser_contrainte_liste('propositions_ia', 'propositions_ia_mode_liste', 'mode_lu = any (array[''auto'', ''manuel'', ''sans_ia''])');
select public.poser_contrainte_liste('propositions_ia', 'propositions_ia_declencheur_liste', 'declencheur = any (array[''arrivee'', ''rattrapage'', ''lecture'', ''relecture''])');
select public.poser_contrainte_liste('propositions_ia', 'propositions_ia_pause_liste',
  'pause_raison is null or (char_length(pause_raison) >= 3 and char_length(pause_raison) <= 300 and pause_raison = btrim(pause_raison) and pause_raison !~ ''[[:cntrl:]]'')');
create index if not exists propositions_ia_objet_idx on public.propositions_ia (espace_id, objet_type, objet_cle, module, case_code, ordre desc);

drop trigger if exists propositions_ia_ajout_seul on public.propositions_ia;
create trigger propositions_ia_ajout_seul before update on public.propositions_ia for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 2. validations_ia
create table if not exists public.validations_ia (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,          -- ordre SÛR : la dernière validation d'une case fait foi
  proposition_id uuid not null,                       -- la proposition (dernière de la case) au moment de la validation
  valeur_retenue text not null,                       -- la valeur décidée (« aucun » est une valeur)
  origine text not null,                              -- ia_auto (robot:regles seulement), ia_validee (proposition gardée), personne (autre valeur)
  juste boolean,                                      -- vrai pour ia_validee ; faux pour personne quand une proposition existait ; nul pour ia_auto et sans proposition
  valide_par text not null default public.utilisateur_courant(),   -- posé par la base (jamais lu dans la demande)
  valide_le timestamptz not null default clock_timestamp()         -- heure réelle, posée par la base (comparée à l'heure d'une réouverture)
);
select public.poser_socle('validations_ia');
alter table public.validations_ia drop constraint if exists validations_ia_proposition_fk;
alter table public.validations_ia add constraint validations_ia_proposition_fk foreign key (espace_id, proposition_id) references public.propositions_ia (espace_id, id);
comment on table public.validations_ia is 'La décision sur chaque case d''une facture : valeur retenue, origine (validée automatiquement, proposition gardée, autre valeur choisie par une personne), juste ou non. Ajout seul : changer la valeur ajoute une ligne, la dernière fait foi.';
comment on column public.validations_ia.ordre is 'Ordre sûr (identité de la base) : la dernière validation d''une case fait foi.';
comment on column public.validations_ia.proposition_id is 'La proposition de l''IA (dernière ligne de la case) au moment de la validation.';
comment on column public.validations_ia.valeur_retenue is 'La valeur décidée : identifiant de l''agence ou du chantier, ou « aucun ».';
comment on column public.validations_ia.origine is 'ia_auto : validée automatiquement (robot:regles seulement) ; ia_validee : proposition de l''IA gardée par une personne ; personne : une autre valeur choisie par une personne.';
comment on column public.validations_ia.juste is 'La proposition de l''IA était-elle juste ? Vrai si gardée, faux si une personne en a choisi une autre, vide sans proposition ou pour une validation automatique.';
comment on column public.validations_ia.valide_par is 'Qui a validé (posé par la base).';
comment on column public.validations_ia.valide_le is 'Quand (heure réelle, posée par la base).';

select public.poser_contrainte_liste('validations_ia', 'validations_ia_origine_liste', 'origine = any (array[''ia_auto'', ''ia_validee'', ''personne''])');
select public.poser_contrainte_liste('validations_ia', 'validations_ia_valeur_liste',
  'char_length(valeur_retenue) >= 1 and char_length(valeur_retenue) <= 80 and valeur_retenue = btrim(valeur_retenue) and valeur_retenue !~ ''[[:cntrl:]]''');
select public.poser_contrainte_liste('validations_ia', 'validations_ia_juste_liste',
  '(origine = ''ia_validee'' and juste is true) or (origine = ''ia_auto'' and juste is null) or (origine = ''personne'' and juste is not true)');
select public.poser_contrainte_liste('validations_ia', 'validations_ia_valide_par_liste', 'public.est_qui_valide(valide_par)');
create index if not exists validations_ia_proposition_idx on public.validations_ia (espace_id, proposition_id, ordre desc);

drop trigger if exists validations_ia_ajout_seul on public.validations_ia;
create trigger validations_ia_ajout_seul before update on public.validations_ia for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 3. marques_traitee_ia
create table if not exists public.marques_traitee_ia (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,          -- la dernière ligne d'une facture fait foi
  facture_id uuid not null,
  action text not null,                               -- poser | annuler
  lot_id uuid not null,                               -- le lot de l'ordre en bloc (une annulation porte le lot qu'elle annule)
  motif text not null
);
select public.poser_socle('marques_traitee_ia');
alter table public.marques_traitee_ia drop constraint if exists marques_traitee_ia_facture_fk;
alter table public.marques_traitee_ia add constraint marques_traitee_ia_facture_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
comment on table public.marques_traitee_ia is 'L''état « Traitée » des anciennes factures déjà acceptées, posé par l''ordre en bloc (sur ordre de Jérôme) et annulable par lot. Ajout seul : la dernière ligne d''une facture fait foi.';
comment on column public.marques_traitee_ia.ordre is 'Ordre sûr (identité de la base) : la dernière ligne d''une facture fait foi.';
comment on column public.marques_traitee_ia.facture_id is 'La facture marquée.';
comment on column public.marques_traitee_ia.action is 'poser (la facture est « Traitée ») ou annuler (elle ne l''est plus).';
comment on column public.marques_traitee_ia.lot_id is 'L''identifiant du lot de l''ordre en bloc ; une annulation porte le lot qu''elle annule.';
comment on column public.marques_traitee_ia.motif is 'Pourquoi (texte court écrit par le serveur).';

select public.poser_contrainte_liste('marques_traitee_ia', 'marques_traitee_ia_action_liste', 'action = any (array[''poser'', ''annuler''])');
select public.poser_contrainte_liste('marques_traitee_ia', 'marques_traitee_ia_motif_liste',
  'char_length(motif) >= 3 and char_length(motif) <= 300 and motif = btrim(motif) and motif !~ ''[[:cntrl:]]''');
create index if not exists marques_traitee_ia_facture_idx on public.marques_traitee_ia (espace_id, facture_id, ordre desc);
create index if not exists marques_traitee_ia_lot_idx on public.marques_traitee_ia (espace_id, lot_id);

drop trigger if exists marques_traitee_ia_ajout_seul on public.marques_traitee_ia;
create trigger marques_traitee_ia_ajout_seul before update on public.marques_traitee_ia for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 4. Les vues (des comptages simples)
-- Une ligne par facture et par case attendue. `valeur_courante` : pour une facture acceptée, l'identité de la facture (agence, chantier ou « aucun ») ; sinon la dernière
-- validation (même d'avant une réouverture : « la dernière valeur »), sinon la proposition. `decidee` : validée depuis la dernière réouverture, ou facture acceptée (agence, chantier).
create or replace view public.factures_cases_ia with (security_invoker = true) as
select i.id as facture_id,
       c.case_code,
       lp.id as proposition_id,
       lp.valeur_proposee,
       lp.mode_lu,
       lp.pause_raison,
       st.statut,
       lv.valeur_retenue as derniere_valeur,
       (lv.valide_le is not null and lv.valide_le > coalesce(ro.reouverte_le, '-infinity'::timestamptz)) as validee_ce_tour,
       (st.statut = 'acceptee' and c.case_code in ('agence', 'chantier')) as decidee_par_acceptation,
       ((lv.valide_le is not null and lv.valide_le > coalesce(ro.reouverte_le, '-infinity'::timestamptz))
         or (st.statut = 'acceptee' and c.case_code in ('agence', 'chantier'))) as decidee,
       case when st.statut = 'acceptee' and c.case_code = 'agence' then i.etablissement_id::text
            when st.statut = 'acceptee' and c.case_code = 'chantier' then coalesce(i.chantier_id::text, 'aucun')
            else coalesce(lv.valeur_retenue, lp.valeur_proposee) end as valeur_courante,
       case when lv.valide_le is not null and lv.valide_le > coalesce(ro.reouverte_le, '-infinity'::timestamptz) then lv.origine
            when st.statut = 'acceptee' and c.case_code in ('agence', 'chantier') then 'decision' end as origine,
       case when lv.valide_le is not null and lv.valide_le > coalesce(ro.reouverte_le, '-infinity'::timestamptz) then lv.valide_par
            when st.statut = 'acceptee' and c.case_code in ('agence', 'chantier') then st.decide_par end as valide_par,
       case when lv.valide_le is not null and lv.valide_le > coalesce(ro.reouverte_le, '-infinity'::timestamptz) then lv.valide_le
            when st.statut = 'acceptee' and c.case_code in ('agence', 'chantier') then st.decide_le end as valide_le
  from public.factures_identite i
  cross join lateral (select distinct p.case_code from public.propositions_ia p
                       where p.module = 'achatsfactures' and p.objet_type = 'facture' and p.objet_cle = i.id::text) c
  cross join lateral (select p.id, p.valeur_proposee, p.mode_lu, p.pause_raison from public.propositions_ia p
                       where p.module = 'achatsfactures' and p.objet_type = 'facture' and p.objet_cle = i.id::text and p.case_code = c.case_code
                       order by p.ordre desc limit 1) lp
  left join lateral (select v.valeur_retenue, v.origine, v.valide_par, v.valide_le from public.validations_ia v join public.propositions_ia p on p.id = v.proposition_id
                      where p.module = 'achatsfactures' and p.objet_type = 'facture' and p.objet_cle = i.id::text and p.case_code = c.case_code
                      order by v.ordre desc limit 1) lv on true
  cross join lateral (select case d.decision when 'accepter' then 'acceptee' when 'refuser' then 'refusee' else 'a_valider' end as statut, d.decide_par, d.decide_le
                        from (select 1) x left join lateral (select d0.decision, d0.decide_par, d0.decide_le from public.factures_decisions d0
                                                              where d0.facture_id = i.id order by d0.rang desc limit 1) d on true) st
  left join lateral (select max(r.decide_le) as reouverte_le from public.factures_decisions r where r.facture_id = i.id and r.decision = 'rouverte') ro on true;
comment on view public.factures_cases_ia is 'Une ligne par facture et par case attendue : proposition de l''IA, dernière valeur, valeur courante, décidée ou non, par qui et comment.';

-- Par facture : statut, cases attendues, cases décidées, marquée « Traitée » par l'ordre en bloc (dernière ligne = poser). Aucun champ « validée automatiquement ».
create or replace view public.factures_etat_ia with (security_invoker = true) as
select i.id as facture_id,
       public.statut_facture_ia(i.id) as statut,
       coalesce(c.attendues, 0)::int as cases_attendues,
       coalesce(c.decidees, 0)::int as cases_decidees,
       coalesce(m.action = 'poser', false) as marquee_traitee
  from public.factures_identite i
  left join lateral (select count(*) as attendues, count(*) filter (where x.decidee) as decidees from public.factures_cases_ia x where x.facture_id = i.id) c on true
  left join lateral (select mt.action from public.marques_traitee_ia mt where mt.facture_id = i.id order by mt.ordre desc limit 1) m on true;
comment on view public.factures_etat_ia is 'Par facture : statut, nombre de cases attendues et décidées, marquée « Traitée » par l''ordre en bloc. Le mot affiché est tiré de ces nombres par etat-ia.js.';

-- ------------------------------------------------------------------ 5. Les cadenas (déclencheurs)
create or replace function public.propositions_ia_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_par_ou text := public.par_ou_courant(); v_deja integer;
begin
  if v_par_ou is null or v_par_ou <> all (array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt', 'robot:courrier', 'robot:regles']) then
    raise exception 'propositions_ia : ce chemin n''écrit aucune proposition' using errcode = 'P0001', detail = 'proposition_voie_refusee';
  end if;
  if new.objet_type = 'facture' then
    if not exists (select 1 from public.factures_identite i where i.id = new.objet_cle::uuid) then
      raise exception 'propositions_ia : facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
    end if;
    -- Une proposition n'est JAMAIS recalculée après la première validation de la case.
    if exists (select 1 from public.validations_ia v join public.propositions_ia p on p.id = v.proposition_id
                where p.module = new.module and p.objet_type = new.objet_type and p.objet_cle = new.objet_cle and p.case_code = new.case_code) then
      raise exception 'propositions_ia : cette case est déjà validée, sa proposition ne change plus' using errcode = 'P0001', detail = 'proposition_figee';
    end if;
    -- Les cases attendues sont FIGÉES à leur création (assurer_cases_facture, seul à poser le réglage de transaction app.cases_facture_ia).
    if coalesce(nullif(current_setting('app.cases_facture_ia', true), ''), '') <> new.objet_cle then
      select count(*) into v_deja from public.propositions_ia p
       where p.module = new.module and p.objet_type = new.objet_type and p.objet_cle = new.objet_cle and p.case_code = new.case_code;
      if v_deja = 0 then
        raise exception 'propositions_ia : cette case n''est pas attendue pour cette facture' using errcode = 'P0001', detail = 'case_non_attendue';
      end if;
    elsif new.declencheur not in ('arrivee', 'rattrapage') then
      raise exception 'propositions_ia : les cases d''une facture se posent à son arrivée ou par le rattrapage' using errcode = 'P0001', detail = 'case_non_attendue';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ba_propositions_ia_garde on public.propositions_ia;
create trigger ba_propositions_ia_garde before insert on public.propositions_ia for each row execute function public.propositions_ia_garde();

create or replace function public.validations_ia_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_par_ou text := public.par_ou_courant(); v_qui text := public.utilisateur_courant(); v_p public.propositions_ia%rowtype;
begin
  select * into v_p from public.propositions_ia p where p.id = new.proposition_id;
  if not found then
    raise exception 'validations_ia : proposition introuvable' using errcode = 'P0001', detail = 'proposition_introuvable';
  end if;
  if exists (select 1 from public.propositions_ia q where q.module = v_p.module and q.objet_type = v_p.objet_type and q.objet_cle = v_p.objet_cle
                and q.case_code = v_p.case_code and q.ordre > v_p.ordre) then
    raise exception 'validations_ia : la proposition a changé' using errcode = 'P0001', detail = 'a_change';
  end if;
  if new.origine = 'ia_auto' then
    -- Base du cadenas de la validation automatique (complété en R3) : seul le robot:regles, par sa voie.
    if v_qui is distinct from 'robot:regles' or v_par_ou is distinct from 'robot:regles' then
      raise exception 'validations_ia : la validation automatique est réservée au robot des règles' using errcode = 'P0001', detail = 'ia_auto_robot_seulement';
    end if;
  else
    if v_par_ou is null or v_par_ou <> all (array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt']) then
      raise exception 'validations_ia : ce chemin ne valide aucune case' using errcode = 'P0001', detail = 'validation_voie_refusee';
    end if;
    if not public.est_personne_valide(v_qui) then
      raise exception 'validations_ia : une case est validée par une personne' using errcode = 'P0001', detail = 'validation_personne_obligatoire';
    end if;
    if (new.origine = 'ia_validee' and (v_p.valeur_proposee is null or new.valeur_retenue <> v_p.valeur_proposee))
       or (new.origine = 'personne' and v_p.valeur_proposee is not null and new.valeur_retenue = v_p.valeur_proposee)
       or (new.origine = 'personne' and new.juste is distinct from (case when v_p.valeur_proposee is null then null else false end)) then
      raise exception 'validations_ia : origine incohérente avec la proposition' using errcode = 'P0001', detail = 'origine_incoherente';
    end if;
  end if;
  if v_p.objet_type = 'facture' and public.statut_facture_ia(v_p.objet_cle::uuid) <> 'a_valider' then
    raise exception 'validations_ia : la facture est déjà décidée' using errcode = 'P0001', detail = 'facture_deja_decidee';
  end if;
  new.valide_par := v_qui;
  new.valide_le := clock_timestamp();
  return new;
end $$;
drop trigger if exists ba_validations_ia_garde on public.validations_ia;
create trigger ba_validations_ia_garde before insert on public.validations_ia for each row execute function public.validations_ia_garde();

create or replace function public.marques_traitee_ia_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_derniere record;
begin
  if public.par_ou_courant() is distinct from 'ecran' or not public.est_personne_valide(public.utilisateur_courant()) then
    raise exception 'marques_traitee_ia : seule une personne, à l''écran, pose ou annule une marque' using errcode = 'P0001', detail = 'marque_voie_refusee';
  end if;
  select m.action, m.lot_id into v_derniere from public.marques_traitee_ia m where m.facture_id = new.facture_id order by m.ordre desc limit 1;
  if new.action = 'poser' then
    if public.statut_facture_ia(new.facture_id) <> 'acceptee' then
      raise exception 'marques_traitee_ia : seule une facture acceptée se marque' using errcode = 'P0001', detail = 'marque_facture_non_acceptee';
    end if;
    if exists (select 1 from public.propositions_ia p where p.module = 'achatsfactures' and p.objet_type = 'facture' and p.objet_cle = new.facture_id::text) then
      raise exception 'marques_traitee_ia : cette facture a ses cases' using errcode = 'P0001', detail = 'marque_facture_avec_cases';
    end if;
    if v_derniere.action = 'poser' then
      raise exception 'marques_traitee_ia : déjà marquée' using errcode = 'P0001', detail = 'marque_deja_posee';
    end if;
  elsif v_derniere.action is distinct from 'poser' or v_derniere.lot_id is distinct from new.lot_id then
    raise exception 'marques_traitee_ia : rien à annuler pour ce lot' using errcode = 'P0001', detail = 'marque_absente';
  end if;
  return new;
end $$;
drop trigger if exists ba_marques_traitee_ia_garde on public.marques_traitee_ia;
create trigger ba_marques_traitee_ia_garde before insert on public.marques_traitee_ia for each row execute function public.marques_traitee_ia_garde();

-- Le report du chantier validé, au COMMIT de la transaction qui accepte la facture (déclencheur différé : après toutes les écritures de decider_facture).
-- Rien si la facture a déjà un chantier, si la décision n'est plus la dernière, si la dernière validation du chantier dit « aucun », ou si le rôle ne lit pas les validations.
create or replace function public.reporter_chantier_valide_ia() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_val text; v_reouv timestamptz;
begin
  -- Le rôle qui accepte doit lire et écrire les cases (porte) ; n8n (ancien chemin) : rien, le calcul se fait sur la décision seule.
  if not has_table_privilege('public.validations_ia', 'select') or not has_table_privilege('public.propositions_ia', 'insert') then return null; end if;
  if (select d.rang from public.factures_decisions d where d.facture_id = new.facture_id order by d.rang desc limit 1) is distinct from new.rang then return null; end if;
  -- L'acceptation n'échoue JAMAIS à cause du moteur : toute erreur ici est annulée (bloc protégé) et la facture se décide comme avant R1.
  begin
    -- Acceptée avant que le rattrapage ne lui pose ses cases : elle les reçoit maintenant (agence et chantier comptent alors comme décidés par l'acceptation).
    perform public.poser_cases_facture_ia(new.facture_id, 'rattrapage');
  exception when others then
    null;
  end;
  if (select i.chantier_id from public.factures_identite i where i.id = new.facture_id) is not null then return null; end if;
  select max(r.decide_le) into v_reouv from public.factures_decisions r where r.facture_id = new.facture_id and r.decision = 'rouverte';
  select v.valeur_retenue into v_val from public.validations_ia v join public.propositions_ia p on p.id = v.proposition_id
   where p.module = 'achatsfactures' and p.objet_type = 'facture' and p.objet_cle = new.facture_id::text and p.case_code = 'chantier'
     and v.valide_le > coalesce(v_reouv, '-infinity'::timestamptz)
   order by v.ordre desc limit 1;
  if v_val is null or v_val = 'aucun' then return null; end if;
  -- Le chantier a pu être terminé, suspendu ou archivé depuis la validation : la facture reste alors sans chantier (comme avant R1).
  begin
    perform public.relier_facture_chantier(new.facture_id, v_val::uuid, new.decide_par, new.decide_par_id);
  exception when others then
    return null;
  end;
  return null;
end $$;
drop trigger if exists zz_reporter_chantier_ia on public.factures_decisions;
create constraint trigger zz_reporter_chantier_ia after insert on public.factures_decisions deferrable initially deferred
  for each row when (new.decision = 'accepter') execute function public.reporter_chantier_valide_ia();

-- ------------------------------------------------------------------ 6. Les portes de la base (droits de l'appelant ; rôle porte seulement)
-- Pose les cases attendues d'une facture qui n'en a pas : une ligne par case (agence, chantier, + bl si le module BL est actif), valeur nulle, réglage courant du fournisseur.
-- IDEMPOTENTE (verrou par facture ; une facture qui a déjà des lignes n'en reçoit aucune de plus : cases figées). Ne regarde PAS le statut (voir les deux appelants).
create or replace function public.poser_cases_facture_ia(p_facture_id uuid, p_declencheur text) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_n integer := 0; v_four uuid; v_case text; v_mode text;
begin
  if p_declencheur is null or p_declencheur not in ('arrivee', 'rattrapage') then
    raise exception 'Cases d''une facture : déclencheur inconnu' using errcode = 'P0001', detail = 'declencheur_invalide';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('propositions_ia|' || coalesce(public.espace_courant(), '') || '|' || coalesce(p_facture_id::text, ''), 0));
  if p_facture_id is null or not exists (select 1 from public.factures_identite i where i.id = p_facture_id) then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if exists (select 1 from public.propositions_ia p where p.module = 'achatsfactures' and p.objet_type = 'facture' and p.objet_cle = p_facture_id::text) then return 0; end if;
  v_four := public.fournisseur_facture_ia(p_facture_id);
  perform set_config('app.cases_facture_ia', p_facture_id::text, true);
  foreach v_case in array (array['agence', 'chantier'] || case when public.module_bl_actif() then array['bl'] else array[]::text[] end) loop
    v_mode := coalesce((select r.mode from public.reglages_ia r where r.module = 'achatsfactures' and r.case_code = v_case and r.cible_type = 'fournisseur'
                          and r.cible_cle = v_four::text order by r.ordre desc limit 1), 'manuel');
    insert into public.propositions_ia (module, case_code, objet_type, objet_cle, valeur_proposee, mode_lu, declencheur, pause_raison)
    values ('achatsfactures', v_case, 'facture', p_facture_id::text, null, v_mode, p_declencheur, null);
    v_n := v_n + 1;
  end loop;
  perform set_config('app.cases_facture_ia', '', true);
  return v_n;
end $$;

-- La porte d'arrivée et du rattrapage : SEULEMENT une facture « à valider » (une facture acceptée ou refusée n'est jamais touchée : 0). Rend le nombre de lignes créées.
create or replace function public.assurer_cases_facture(p_facture_id uuid, p_declencheur text default 'arrivee') returns integer
language plpgsql
set search_path = public, pg_temp as $$
begin
  if p_facture_id is not null and exists (select 1 from public.factures_identite i where i.id = p_facture_id) and public.statut_facture_ia(p_facture_id) <> 'a_valider' then
    return 0;
  end if;
  return public.poser_cases_facture_ia(p_facture_id, p_declencheur);
end $$;

-- La passe de rattrapage : les factures « à valider » sans aucune ligne de cases (arrivées par n8n, par un ancien chemin, ou avant le moteur), les plus anciennes d'abord.
-- Jamais une facture acceptée ou refusée. Rend le nombre de factures qui ont reçu leurs lignes.
create or replace function public.rattraper_cases_factures(p_limite integer default 200) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid; v_n integer := 0;
begin
  for v_id in
    select i.id from public.factures_identite i
     where public.statut_facture_ia(i.id) = 'a_valider'
       and not exists (select 1 from public.propositions_ia p where p.module = 'achatsfactures' and p.objet_type = 'facture' and p.objet_cle = i.id::text)
     order by i.cree_le, i.id
     limit greatest(1, least(coalesce(p_limite, 200), 500))
  loop
    if public.assurer_cases_facture(v_id, 'rattrapage') > 0 then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;

-- Valider une ou plusieurs cases d'une facture « à valider », par une personne. p_cases : [{ case_code, valeur, valeur_affichee, proposition_attendue, pause_attendue }]
-- (les trois dernières = ce que l'écran montrait ; nul = rien). Une seule différence avec la base = refus « a_change », rien n'est écrit (une seule transaction).
-- Proposition gardée = ia_validee (juste) ; autre valeur = personne (juste faux s'il y avait une proposition, nul sinon). Même valeur déjà décidée = rien de plus.
create or replace function public.valider_cases_ia(p_facture_id uuid, p_cases jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.utilisateur_courant(); v_c jsonb; v_case text; v_val text; v_l record; v_n integer := 0; v_inchangees integer := 0; v_origine text; v_juste boolean;
begin
  if not public.est_personne_valide(v_qui) then
    raise exception 'Validation : une case est validée par une personne' using errcode = 'P0001', detail = 'validation_personne_obligatoire';
  end if;
  if p_cases is null or jsonb_typeof(p_cases) <> 'array' or jsonb_array_length(p_cases) not between 1 and 10
     or (select count(distinct x ->> 'case_code') from jsonb_array_elements(p_cases) x) <> jsonb_array_length(p_cases) then
    raise exception 'Validation : demande invalide' using errcode = 'P0001', detail = 'demande_invalide';
  end if;
  for v_c in select x from jsonb_array_elements(p_cases) x loop
    if jsonb_typeof(v_c) <> 'object' or jsonb_typeof(v_c -> 'case_code') is distinct from 'string' or jsonb_typeof(v_c -> 'valeur') is distinct from 'string'
       or exists (select 1 from jsonb_object_keys(v_c) k where k not in ('case_code', 'valeur', 'valeur_affichee', 'proposition_attendue', 'pause_attendue'))
       or coalesce(jsonb_typeof(v_c -> 'valeur_affichee'), 'null') not in ('string', 'null') or coalesce(jsonb_typeof(v_c -> 'proposition_attendue'), 'null') not in ('string', 'null')
       or coalesce(jsonb_typeof(v_c -> 'pause_attendue'), 'null') not in ('string', 'null') then
      raise exception 'Validation : demande invalide' using errcode = 'P0001', detail = 'demande_invalide';
    end if;
  end loop;
  perform pg_advisory_xact_lock(hashtextextended('propositions_ia|' || coalesce(public.espace_courant(), '') || '|' || coalesce(p_facture_id::text, ''), 0));
  if p_facture_id is null or not exists (select 1 from public.factures_identite i where i.id = p_facture_id) then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if public.statut_facture_ia(p_facture_id) <> 'a_valider' then
    raise exception 'Validation : la facture est déjà décidée' using errcode = 'P0001', detail = 'facture_deja_decidee';
  end if;
  perform public.assurer_cases_facture(p_facture_id, 'rattrapage');
  for v_c in select x from jsonb_array_elements(p_cases) x loop
    v_case := v_c ->> 'case_code';
    v_val := btrim(v_c ->> 'valeur');
    select * into v_l from public.factures_cases_ia c where c.facture_id = p_facture_id and c.case_code = v_case;
    if not found then
      raise exception 'Validation : cette case n''est pas attendue pour cette facture' using errcode = 'P0001', detail = 'case_non_attendue';
    end if;
    if v_l.valeur_courante is distinct from (v_c ->> 'valeur_affichee') or v_l.valeur_proposee is distinct from (v_c ->> 'proposition_attendue')
       or v_l.pause_raison is distinct from (v_c ->> 'pause_attendue') then
      raise exception 'Validation : la facture a changé' using errcode = 'P0001', detail = 'a_change';
    end if;
    if v_case = 'agence' then
      if v_val !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or not exists (select 1 from public.etablissements_fournisseur e where e.id = v_val::uuid) then
        raise exception 'Validation : agence introuvable' using errcode = 'P0001', detail = 'valeur_invalide';
      end if;
    elsif v_case = 'chantier' then
      if v_val <> 'aucun' and (v_val !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or not exists (select 1 from public.chantiers ch where ch.id = v_val::uuid)) then
        raise exception 'Validation : chantier introuvable' using errcode = 'P0001', detail = 'valeur_invalide';
      end if;
      -- Mêmes règles que la liaison d'une facture à un chantier (005) : jamais un chantier terminé, suspendu ou archivé.
      if v_val <> 'aucun' and exists (select 1 from public.chantiers ch where ch.id = v_val::uuid and (ch.statut::text in ('termine', 'suspendu') or ch.archive)) then
        raise exception 'Validation : ce chantier est terminé, suspendu ou archivé' using errcode = 'P0001', detail = 'chantier_ferme';
      end if;
    elsif v_case = 'bl' and v_val <> 'aucun' then   -- aucune affectation de BL tant que le module Rapprochement BL n'existe pas : seulement « Aucun BL »
      raise exception 'Validation : seul « aucun » est possible pour le BL' using errcode = 'P0001', detail = 'valeur_invalide';
    end if;
    if v_l.validee_ce_tour and v_l.derniere_valeur = v_val then
      v_inchangees := v_inchangees + 1;
      continue;
    end if;
    if v_l.valeur_proposee is not null and v_val = v_l.valeur_proposee then v_origine := 'ia_validee'; v_juste := true;
    else v_origine := 'personne'; v_juste := case when v_l.valeur_proposee is null then null else false end; end if;
    insert into public.validations_ia (proposition_id, valeur_retenue, origine, juste) values (v_l.proposition_id, v_val, v_origine, v_juste);
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('validees', v_n, 'inchangees', v_inchangees);
end $$;

-- « N suggestions validées sur les M dernières » d'un fournisseur et d'une case : seules les suggestions JUGÉES par une personne comptent (la première validation de chaque
-- proposition : gardée = validée, autre valeur = corrigée) ; les validations automatiques sont écartées (comme le bilan du Courrier, 071). Moins de M : ce qu'il y a.
create or replace function public.fiabilite_suggestions_ia(p_module text, p_case text, p_fournisseur_id uuid, p_n integer) returns table (validees integer, jugees integer)
language sql stable
set search_path = public, pg_temp as $$
  with premieres as (
    select distinct on (v.proposition_id) v.proposition_id, v.origine, v.juste, v.ordre
      from public.validations_ia v join public.propositions_ia p on p.id = v.proposition_id
     where p.module = p_module and p.case_code = p_case and p.objet_type = 'facture' and public.fournisseur_facture_ia(p.objet_cle::uuid) = p_fournisseur_id
     order by v.proposition_id, v.ordre
  ), dernieres as (
    select * from premieres where origine <> 'ia_auto' and juste is not null order by ordre desc limit greatest(1, least(coalesce(p_n, 20), 100))
  )
  select (count(*) filter (where juste))::int, count(*)::int from dernieres
$$;

-- L'ORDRE EN BLOC « Traitée » (sur ordre explicite de Jérôme ; le serveur vérifie la personne AVANT d'ouvrir la base). Filtre fermé : acceptée avant p_acceptee_avant (date passée,
-- heure de Paris), fournisseur facultatif ; toujours : acceptée, hors test, sans ligne de cases, sans marque « poser » en vigueur. p_empreinte nulle : rien n'est écrit, la
-- fonction rend le nombre et l'empreinte (essai). Avec l'empreinte de l'essai : une ligne « poser » par facture, un lot commun ; empreinte différente : refus essai_perime.
create or replace function public.marquer_traitee_ia_bloc(p_acceptee_avant date, p_fournisseur_id uuid, p_empreinte text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_ids uuid[]; v_n integer; v_max text; v_empreinte text; v_lot uuid;
begin
  if not public.est_personne_valide(public.utilisateur_courant()) then
    raise exception 'Ordre en bloc : une personne seulement' using errcode = 'P0001', detail = 'marque_voie_refusee';
  end if;
  if p_acceptee_avant is null or p_acceptee_avant > (now() at time zone 'Europe/Paris')::date then
    raise exception 'Ordre en bloc : la date doit être passée' using errcode = 'P0001', detail = 'filtre_invalide';
  end if;
  select coalesce(array_agg(x.id order by x.id), array[]::uuid[]), count(*)::int, max(x.id::text) into v_ids, v_n, v_max
    from (select i.id from public.factures_identite i
            left join public.etablissements_fournisseur e on e.id = i.etablissement_id
            cross join lateral (select d.decision, d.decide_le from public.factures_decisions d where d.facture_id = i.id order by d.rang desc limit 1) d
           where d.decision = 'accepter' and d.decide_le < (p_acceptee_avant::timestamp at time zone 'Europe/Paris')
             and (p_fournisseur_id is null or coalesce(e.fournisseur_id, i.fournisseur_id) = p_fournisseur_id)
             and not exists (select 1 from public.v_factures_test t where t.facture_id = i.id)
             and not exists (select 1 from public.propositions_ia p where p.module = 'achatsfactures' and p.objet_type = 'facture' and p.objet_cle = i.id::text)
             and coalesce((select m.action from public.marques_traitee_ia m where m.facture_id = i.id order by m.ordre desc limit 1), 'annuler') <> 'poser') x;
  v_empreinte := md5(concat_ws('|', 'regles_bloc_marquer', p_acceptee_avant::text, coalesce(p_fournisseur_id::text, '-'), v_n::text, coalesce(v_max, '-')));
  if p_empreinte is null then
    return jsonb_build_object('nombre', v_n, 'empreinte', v_empreinte, 'lot_id', null);
  end if;
  if p_empreinte <> v_empreinte then
    raise exception 'Ordre en bloc : l''essai à blanc ne correspond plus' using errcode = 'P0001', detail = 'essai_perime';
  end if;
  if v_n = 0 then return jsonb_build_object('nombre', 0, 'empreinte', v_empreinte, 'lot_id', null); end if;
  v_lot := gen_random_uuid();
  insert into public.marques_traitee_ia (facture_id, action, lot_id, motif)
  select f, 'poser', v_lot, 'Ordre en bloc : acceptée avant le ' || to_char(p_acceptee_avant, 'DD/MM/YYYY') from unnest(v_ids) f;
  return jsonb_build_object('nombre', v_n, 'empreinte', v_empreinte, 'lot_id', v_lot);
end $$;

-- Annuler un lot : une ligne « annuler » par facture du lot dont la marque en vigueur vient de ce lot. Rend le nombre (0 : rien à annuler).
create or replace function public.annuler_traitee_ia_bloc(p_lot_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_n integer;
begin
  if not public.est_personne_valide(public.utilisateur_courant()) then
    raise exception 'Ordre en bloc : une personne seulement' using errcode = 'P0001', detail = 'marque_voie_refusee';
  end if;
  insert into public.marques_traitee_ia (facture_id, action, lot_id, motif)
  select x.facture_id, 'annuler', p_lot_id, 'Annulation de l''ordre en bloc'
    from (select distinct on (m.facture_id) m.facture_id, m.action, m.lot_id from public.marques_traitee_ia m
           where m.facture_id in (select m2.facture_id from public.marques_traitee_ia m2 where m2.lot_id = p_lot_id)
           order by m.facture_id, m.ordre desc) x
   where x.action = 'poser' and x.lot_id = p_lot_id;
  get diagnostics v_n = row_count;
  return jsonb_build_object('nombre', v_n, 'lot_id', p_lot_id);
end $$;

-- ------------------------------------------------------------------ 7. Les droits, rôle par rôle (007 redonne tout à n8n et aux indicateurs : ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.propositions_ia, public.validations_ia, public.marques_traitee_ia from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.propositions_ia, public.validations_ia, public.marques_traitee_ia to porte;
revoke all on public.factures_cases_ia, public.factures_etat_ia from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.factures_cases_ia, public.factures_etat_ia to porte;
do $$
declare f text;
begin
  foreach f in array array['module_bl_actif()', 'statut_facture_ia(uuid)', 'fournisseur_facture_ia(uuid)', 'poser_cases_facture_ia(uuid, text)', 'propositions_ia_garde()', 'validations_ia_garde()', 'marques_traitee_ia_garde()',
                           'reporter_chantier_valide_ia()', 'assurer_cases_facture(uuid, text)', 'rattraper_cases_factures(integer)', 'valider_cases_ia(uuid, jsonb)',
                           'fiabilite_suggestions_ia(text, text, uuid, integer)', 'marquer_traitee_ia_bloc(date, uuid, text)', 'annuler_traitee_ia_bloc(uuid)'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
  end loop;
  foreach f in array array['module_bl_actif()', 'statut_facture_ia(uuid)', 'fournisseur_facture_ia(uuid)', 'poser_cases_facture_ia(uuid, text)', 'assurer_cases_facture(uuid, text)', 'rattraper_cases_factures(integer)',
                           'valider_cases_ia(uuid, jsonb)', 'fiabilite_suggestions_ia(text, text, uuid, integer)', 'marquer_traitee_ia_bloc(date, uuid, text)', 'annuler_traitee_ia_bloc(uuid)'] loop
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 8. Le registre
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('propositions_ia', 'source', null, null, false,
   'La provenance de chaque case d''une facture (agence, chantier, BL) : ce que l''IA propose, le réglage lu, la raison d''une pause. Les lignes d''une facture sont ses cases attendues, figées à leur création.',
   'Ajout seul : plusieurs lignes par case ; la plus récente fait foi, et plus aucune ne s''ajoute après la première validation.'),
  ('validations_ia', 'source', null, null, false,
   'La décision sur chaque case d''une facture : valeur retenue, origine (automatique, proposition gardée, autre valeur), juste ou non, qui et quand.',
   'Ajout seul : changer la valeur ajoute une ligne ; la plus récente fait foi.'),
  ('marques_traitee_ia', 'source', null, null, false,
   'L''état « Traitée » des anciennes factures déjà acceptées, posé par l''ordre en bloc et annulable par lot.',
   'Ajout seul : la dernière ligne d''une facture fait foi (poser ou annuler).')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

-- Comme 088 : PAS de poser_listes_fermees() ; chaque table reçoit ses listes du socle, son « par où » et son identifiant figé ; la liste des tables du journal est refaite (verrou pris plus haut).
select public.poser_listes_socle('propositions_ia');
select public.poser_listes_socle('validations_ia');
select public.poser_listes_socle('marques_traitee_ia');
select public.poser_liste_tables_journal();
select public.poser_par_ou('propositions_ia');
select public.poser_par_ou('validations_ia');
select public.poser_par_ou('marques_traitee_ia');
select public.poser_id_fige('propositions_ia');
select public.poser_id_fige('validations_ia');
select public.poser_id_fige('marques_traitee_ia');

select public.remplir_mode_emploi();
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
