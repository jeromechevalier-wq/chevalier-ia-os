-- 107 : l'ACQUITTEMENT des écarts de lecture de l'IA et le geste « pris en compte » d'une erreur connue (PR R-C1 de l'écran « Taux de réussite de la lecture IA » : la base seulement).
-- PLAN : PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, après 091 et 092 : sauvegarde avant, répétition à blanc, une transaction, chaque espace qui a 091 et 092.
-- Elle ne dépend QUE de 091 et 092 (donc de 036, 074 et 075) et des rôles robot_courrier (054) et robot_lecture (058). Aucune ligne existante n'est lue en écriture ni modifiée.
-- Elle ne touche AUCUN objet créé par 092, sauf deux, recopiés à l'identique puis complétés : la liste fermée des gestes du journal (+ pris_en_compte) et la garde du journal
-- (+ une branche pour pris_en_compte). Les colonnes nouvelles vivent dans des vues NEUVES : un rejeu de 092 (le test 92 le fait, tester.js aussi au 2e passage) ne peut pas retirer
-- de colonne d'une de ses vues (« cannot drop columns from view »).
--
-- Ce que fait ce fichier :
--   1. Une table neuve, en AJOUT SEUL : ecarts_acquittements (un geste sur UN écart : resolu, ignore, pris_en_compte, remis_a_regarder ; une phrase facultative).
--   2. La vue v_ecarts_suivi (security_invoker) : une ligne par écart qui a au moins un acquittement OU un rattachement courant à une erreur connue ; « traite » = rattaché, ou dernier geste
--      parmi resolu, ignore, pris_en_compte. Un écart absent de la vue est « à regarder ».
--   3. Le geste « pris_en_compte » du registre (092) : on le sait, pas de correctif pour l'instant. Il ne change PAS le statut (une erreur revenue et prise en compte reste « revenue ») ;
--      il éteint seulement l'alerte tant qu'il est EN VIGUEUR : son ordre dépasse celui du DERNIER geste parmi correctif_note, rouverte, classee_sans_suite de cette erreur (0 s'il n'y en a aucun).
--      Cette définition ne dépend ni du cycle ni de la trace « reapparue » (qui peut avoir du retard). Un nouveau correctif, une réouverture ou un classement le périment.
--   4. La vue v_erreurs_connues_suivi (security_invoker) : une ligne par erreur qui a une prise en compte EN VIGUEUR. v_erreurs_connues_etat (092) n'est PAS modifiée.
--   5. Les cadenas et les droits : porte lit les deux vues et écrit (ajout seul) les acquittements ; n8n (robot_reflets), indicateurs, robot_courrier, robot_lecture : AUCUN droit.
-- Décision prise seul : des écarts lus sous le MÊME correctif après une prise en compte ne rallument pas l'alerte (seul un nouveau correctif ou une réouverture la périme).
-- « Ignoré » sur un écart ne change pas le taux (ce n'est pas la cause « Autre ») : le taux ne lit jamais cette table.
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Installable SEULE, après 091 et 092 : son fichier, jamais un rejeu complet.
--   (2) APRÈS UN REJEU DE 092 SEULE, REJOUER 107 : 092 refait la garde du journal et la liste des gestes SANS pris_en_compte (un geste « pris en compte » serait alors refusé ; précédent : 053).
--   (3) Après tout rejeu de 007 (droits des robots) : rejouer 091, 092 PUIS 107 (ses « revoke » reprennent les droits que 007 redonne).
--   (4) scripts/107-revenir.sql retire seulement les droits de porte : la lecture des écarts et le registre marchent comme avant 107 (le serveur le voit et rend « suivi pas installé »).
--   (5) Les fonctions et déclencheurs de ce fichier sont volatiles (défaut), jamais « stable » ni « security definer ».
-- Rejouable. Retour arrière : scripts/107-revenir.sql (aucune ligne n'est effacée).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_ecarts_lecture') is null or to_regclass('public.ecarts_lecture') is null or to_regclass('public.erreurs_connues') is null
     or to_regclass('public.erreurs_connues_journal') is null or to_regclass('public.erreurs_connues_ecarts') is null or to_regclass('public.v_erreurs_connues_etat') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '107 demande les migrations 091 et 092 et les rôles robot_courrier (054) et robot_lecture (058)';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. ecarts_acquittements
create table if not exists public.ecarts_acquittements (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                                            -- ordre SÛR : le dernier geste d'un écart = l'ordre le plus grand
  source_ecart text not null,                                                           -- liste fermée : ecarts_lecture | factures_corrections
  ecart_id uuid not null,                                                               -- l'écart (ecart_id de v_ecarts_lecture) : pas de clé étrangère possible (deux tables), la garde vérifie
  geste text not null,                                                                  -- liste fermée : resolu | ignore | pris_en_compte | remis_a_regarder
  phrase text                                                                           -- facultative : ce qu'on en dit
);
select public.poser_socle('ecarts_acquittements');
select public.poser_listes_socle('ecarts_acquittements');
select public.poser_par_ou('ecarts_acquittements');
comment on table public.ecarts_acquittements is 'L''acquittement d''un écart de lecture de l''IA (Résolu, Ignoré, Pris en compte, Remis à regarder), une ligne par geste : ajout seul, gardé pour toujours. Le dernier geste d''un écart fait foi. Ne change jamais le taux de réussite.';
comment on column public.ecarts_acquittements.ordre is 'Ordre sûr (identité de la base) : le dernier geste d''un écart est la ligne d''ordre le plus grand.';
comment on column public.ecarts_acquittements.source_ecart is 'D''où vient l''écart : ecarts_lecture ou factures_corrections (liste fermée).';
comment on column public.ecarts_acquittements.ecart_id is 'L''écart (ecart_id de v_ecarts_lecture), du même espace : la garde vérifie qu''il existe.';
comment on column public.ecarts_acquittements.geste is 'resolu, ignore, pris_en_compte ou remis_a_regarder (liste fermée). remis_a_regarder seulement après un acquittement.';
comment on column public.ecarts_acquittements.phrase is 'Facultative : 1 à 300 caractères, sans espace de bord ni caractère de contrôle.';

select public.poser_contrainte_liste('ecarts_acquittements', 'ecarts_acquittements_source_liste', 'source_ecart = any (array[''ecarts_lecture'', ''factures_corrections''])');
select public.poser_contrainte_liste('ecarts_acquittements', 'ecarts_acquittements_geste_liste', 'geste = any (array[''resolu'', ''ignore'', ''pris_en_compte'', ''remis_a_regarder''])');
select public.poser_contrainte_liste('ecarts_acquittements', 'ecarts_acquittements_texte_liste',
  'phrase is null or (char_length(phrase) >= 1 and char_length(phrase) <= 300 and phrase = btrim(phrase) and phrase !~ ''[[:cntrl:]]'')');
create index if not exists ecarts_acquittements_cle_idx on public.ecarts_acquittements (espace_id, source_ecart, ecart_id, ordre desc);

drop trigger if exists ecarts_acquittements_ajout_seul on public.ecarts_acquittements;
create trigger ecarts_acquittements_ajout_seul before update on public.ecarts_acquittements for each row execute function public.ajout_seul();

-- La garde (« ba_ » : lue APRÈS le « par où » posé par le socle) : voie, personne, verrou PAR ÉCART, l'écart existe (même espace : la sécurité par ligne de v_ecarts_lecture le garantit),
-- « remis à regarder » seulement après un acquittement, un geste identique au dernier refusé.
create or replace function public.ecarts_acquittements_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_par_ou text := public.par_ou_courant(); v_qui text := public.utilisateur_courant(); v_dernier text;
begin
  if v_par_ou is null or v_par_ou <> all (array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt']) then
    raise exception 'ecarts_acquittements : ce chemin n''écrit aucun acquittement (écran ou assistant seulement)' using errcode = 'P0001', detail = 'acquittement_voie_refusee';
  end if;
  if not public.est_personne_valide(v_qui) then
    raise exception 'ecarts_acquittements : un acquittement est écrit au nom d''une personne' using errcode = 'P0001', detail = 'acquittement_personne_obligatoire';
  end if;
  -- Une valeur hors liste, ou un champ obligatoire vide : la contrainte de la table la refusera, sans passer par les recherches ci-dessous.
  if new.source_ecart is null or new.source_ecart <> all (array['ecarts_lecture', 'factures_corrections']) or new.ecart_id is null
     or new.geste is null or new.geste <> all (array['resolu', 'ignore', 'pris_en_compte', 'remis_a_regarder']) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ecarts_acquittements|' || new.espace_id || '|' || new.source_ecart || '|' || new.ecart_id::text, 0));
  if not exists (select 1 from public.v_ecarts_lecture v where v.source_ecart = new.source_ecart and v.ecart_id = new.ecart_id) then
    raise exception 'ecarts_acquittements : cet écart n''existe pas' using errcode = 'P0001', detail = 'acquittement_ecart_introuvable';
  end if;
  select a.geste into v_dernier from public.ecarts_acquittements a
   where a.espace_id = new.espace_id and a.source_ecart = new.source_ecart and a.ecart_id = new.ecart_id order by a.ordre desc limit 1;
  if new.geste = 'remis_a_regarder' then
    if v_dernier is null or v_dernier = 'remis_a_regarder' then
      raise exception 'ecarts_acquittements : rien à remettre à regarder (aucun acquittement en cours)' using errcode = 'P0001', detail = 'acquittement_rien_a_remettre';
    end if;
  elsif v_dernier is not distinct from new.geste then
    raise exception 'ecarts_acquittements : cet écart a déjà ce geste' using errcode = 'P0001', detail = 'acquittement_deja';
  end if;
  return new;
end $$;
revoke all on function public.ecarts_acquittements_garde() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
drop trigger if exists ba_ecarts_acquittements_garde on public.ecarts_acquittements;
create trigger ba_ecarts_acquittements_garde before insert on public.ecarts_acquittements for each row execute function public.ecarts_acquittements_garde();

-- ------------------------------------------------------------------ 2. La vue v_ecarts_suivi
-- Le dernier acquittement d'un écart, et son rattachement COURANT (même définition que v_erreurs_connues_cas : la dernière ligne d'origine main, si elle n'est pas retirée).
-- Elle ne lit que deux petites tables (et le numéro de l'erreur) : jamais le pont de v_ecarts_lecture.
create or replace view public.v_ecarts_suivi with (security_invoker = true) as
select coalesce(d.espace_id, r.espace_id) as espace_id, coalesce(d.source_ecart, r.source_ecart) as source_ecart, coalesce(d.ecart_id, r.ecart_id) as ecart_id,
       d.geste as dernier_geste, d.phrase, d.cree_par as geste_par, d.cree_le as geste_le, r.numero as erreur_numero,
       (r.numero is not null or coalesce(d.geste in ('resolu', 'ignore', 'pris_en_compte'), false)) as traite
  from (select distinct on (a.espace_id, a.source_ecart, a.ecart_id) a.espace_id, a.source_ecart, a.ecart_id, a.geste, a.phrase, a.cree_par, a.cree_le
          from public.ecarts_acquittements a
         order by a.espace_id, a.source_ecart, a.ecart_id, a.ordre desc) d
  full join (select x.espace_id, x.source_ecart, x.ecart_id, e.numero
               from public.erreurs_connues_ecarts x
               join public.erreurs_connues e on e.espace_id = x.espace_id and e.id = x.erreur_id
              where x.origine = 'main' and not x.retire
                and not exists (select 1 from public.erreurs_connues_ecarts later
                                 where later.espace_id = x.espace_id and later.source_ecart = x.source_ecart and later.ecart_id = x.ecart_id and later.origine = 'main' and later.ordre > x.ordre)) r
    on r.espace_id = d.espace_id and r.source_ecart = d.source_ecart and r.ecart_id = d.ecart_id;
comment on view public.v_ecarts_suivi is 'Le suivi des écarts de lecture : une ligne par écart qui a au moins un acquittement ou un rattachement courant à une erreur connue. traite = rattaché, ou dernier geste parmi resolu, ignore, pris_en_compte. Un écart absent de cette vue est « à regarder ». Rien n''est effacé.';

-- ------------------------------------------------------------------ 3. Le geste « pris_en_compte » du registre (092) : la liste des gestes, puis la garde recopiée À L'IDENTIQUE + une branche
select public.poser_contrainte_liste('erreurs_connues_journal', 'erreurs_connues_journal_geste_liste', 'geste = any (array[''correctif_note'', ''reapparue'', ''rouverte'', ''classee_sans_suite'', ''pris_en_compte''])');
comment on column public.erreurs_connues_journal.geste is 'correctif_note, reapparue, rouverte, classee_sans_suite ou pris_en_compte (liste fermée, 107). Pas de geste « ouverte » : l''état ouvert est l''absence de correctif.';

-- ------------------------------------------------------------------ 4. La vue v_erreurs_connues_suivi (posée AVANT la garde, qui la lit)
-- UNE définition de « en vigueur » : la dernière prise en compte, si son ordre dépasse celui du dernier geste parmi correctif_note, rouverte, classee_sans_suite (0 s'il n'y en a aucun).
create or replace view public.v_erreurs_connues_suivi with (security_invoker = true) as
select j.espace_id, j.erreur_id, j.cree_le as prise_en_compte_le, j.cree_par as prise_en_compte_par, j.description as prise_en_compte_phrase
  from public.erreurs_connues_journal j
 where j.geste = 'pris_en_compte'
   and j.ordre = (select max(p.ordre) from public.erreurs_connues_journal p where p.espace_id = j.espace_id and p.erreur_id = j.erreur_id and p.geste = 'pris_en_compte')
   and j.ordre > coalesce((select max(k.ordre) from public.erreurs_connues_journal k
                            where k.espace_id = j.espace_id and k.erreur_id = j.erreur_id and k.geste in ('correctif_note', 'rouverte', 'classee_sans_suite')), 0);
comment on view public.v_erreurs_connues_suivi is 'Une ligne par erreur connue qui a une prise en compte EN VIGUEUR (ordre plus grand que le dernier correctif, la dernière réouverture et le dernier classement). Elle éteint l''alerte d''une erreur revenue sans changer son statut.';

-- Le journal : la fonction de 092, recopiée à l'identique, plus UNE branche (pris_en_compte).
create or replace function public.erreurs_connues_journal_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_par_ou text := public.par_ou_courant(); v_qui text := public.utilisateur_courant(); v_et record;
  v_aujourdhui date := (now() at time zone 'Europe/Paris')::date; v_cycle integer; v_precedente date;
begin
  if v_par_ou is null or v_par_ou <> all (array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt']) then
    raise exception 'erreurs_connues_journal : ce chemin n''écrit aucun geste (écran ou assistant seulement)' using errcode = 'P0001', detail = 'erreur_voie_refusee';
  end if;
  if not public.est_personne_valide(v_qui) then
    raise exception 'erreurs_connues_journal : un geste est écrit au nom d''une personne' using errcode = 'P0001', detail = 'erreur_personne_obligatoire';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('erreurs_connues|' || new.espace_id || '|' || new.erreur_id::text, 0));
  select s.* into v_et from public.v_erreurs_connues_etat s where s.espace_id = new.espace_id and s.erreur_id = new.erreur_id;
  if not found then return new; end if;   -- erreur inconnue : la clé étrangère refusera

  if new.geste = 'correctif_note' then
    if v_et.statut = 'classee_sans_suite' then
      raise exception 'erreurs_connues_journal : cette erreur est classée sans suite (la rouvrir d''abord)' using errcode = 'P0001', detail = 'erreur_classee';
    end if;
    if new.mis_en_ligne_le is not null then
      if new.mis_en_ligne_le > v_aujourdhui or new.mis_en_ligne_le < date '2020-01-01' then
        raise exception 'erreurs_connues_journal : le jour de mise en ligne est dans le futur ou avant 2020' using errcode = 'P0001', detail = 'erreur_date_invalide';
      end if;
      -- Les fenêtres des cycles ne se croisent pas : pas avant le jour de mise en ligne d'un correctif d'un cycle précédent.
      v_cycle := 1 + (select count(*) from public.erreurs_connues_journal j where j.espace_id = new.espace_id and j.erreur_id = new.erreur_id and j.geste = 'reapparue');
      select max(j.mis_en_ligne_le) into v_precedente from public.erreurs_connues_journal j
       where j.espace_id = new.espace_id and j.erreur_id = new.erreur_id and j.geste = 'correctif_note' and j.cycle < v_cycle;
      if v_precedente is not null and new.mis_en_ligne_le < v_precedente then
        raise exception 'erreurs_connues_journal : le jour de mise en ligne précède celui du correctif du cycle précédent' using errcode = 'P0001', detail = 'erreur_date_anterieure';
      end if;
    end if;
  elsif new.geste = 'classee_sans_suite' then
    if v_et.statut = 'classee_sans_suite' then
      raise exception 'erreurs_connues_journal : cette erreur est déjà classée sans suite' using errcode = 'P0001', detail = 'erreur_deja_classee';
    end if;
  elsif new.geste = 'rouverte' then
    if v_et.statut <> 'classee_sans_suite' and v_et.correctif_ordre is null then
      raise exception 'erreurs_connues_journal : rien à rouvrir (ni correctif en vigueur ni classement)' using errcode = 'P0001', detail = 'erreur_rien_a_rouvrir';
    end if;
  elsif new.geste = 'reapparue' then
    -- Aucun faux geste : le statut calculé doit être « réapparue » et aucun geste reapparue ne doit déjà suivre le correctif en vigueur.
    if v_et.statut <> 'reapparue'
       or exists (select 1 from public.erreurs_connues_journal j where j.espace_id = new.espace_id and j.erreur_id = new.erreur_id and j.geste = 'reapparue' and j.ordre > v_et.correctif_ordre) then
      raise exception 'erreurs_connues_journal : cette erreur n''est pas réapparue (ou sa réapparition est déjà notée)' using errcode = 'P0001', detail = 'erreur_reapparition_injustifiee';
    end if;
  elsif new.geste = 'pris_en_compte' then
    -- 107 : « on le sait, pas de correctif pour l'instant ». Refusé sur une erreur classée, sur une erreur corrigée (rien à prendre en compte), ou si une prise en compte est déjà EN VIGUEUR.
    if v_et.statut = 'classee_sans_suite' then
      raise exception 'erreurs_connues_journal : cette erreur est classée sans suite (la rouvrir d''abord)' using errcode = 'P0001', detail = 'erreur_classee';
    end if;
    if v_et.statut = 'corrigee' then
      raise exception 'erreurs_connues_journal : cette erreur est corrigée : rien à prendre en compte' using errcode = 'P0001', detail = 'erreur_rien_a_prendre_en_compte';
    end if;
    if exists (select 1 from public.v_erreurs_connues_suivi s where s.espace_id = new.espace_id and s.erreur_id = new.erreur_id) then
      raise exception 'erreurs_connues_journal : cette erreur est déjà prise en compte' using errcode = 'P0001', detail = 'erreur_deja_prise_en_compte';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.erreurs_connues_journal_garde() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;

-- ------------------------------------------------------------------ 5. Les droits, rôle par rôle (007 redonne tout à n8n et aux indicateurs : ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.ecarts_acquittements from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.ecarts_acquittements to porte;
revoke all on public.v_ecarts_suivi, public.v_erreurs_connues_suivi from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_ecarts_suivi, public.v_erreurs_connues_suivi to porte;

-- ------------------------------------------------------------------ 6. Le registre
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('ecarts_acquittements', 'source', null, null, false,
   'L''acquittement d''un écart de lecture de l''IA (Résolu, Ignoré, Pris en compte, Remis à regarder) : une ligne par geste, gardée pour toujours ; le dernier geste d''un écart fait foi.',
   'Ajout seul : plusieurs lignes par écart sont normales (acquitter, remettre à regarder) ; la plus récente fait foi.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

-- Comme 091 et 092 : PAS de poser_listes_fermees() ; la table a reçu ses listes du socle et son « par où » plus haut ; ici : la liste des tables du journal (verrou pris plus haut) et l'identifiant figé.
select public.poser_liste_tables_journal();
select public.poser_id_fige('ecarts_acquittements');

select public.remplir_mode_emploi();
-- Rien de cette table ne se saisit dans un tableau de données : l'acquittement se fait depuis l'écran « Taux de réussite de la lecture IA » et ses outils.
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'L''acquittement des écarts de lecture se fait depuis l''écran « Taux de réussite de la lecture IA », pas dans un tableau de données.'
 where objet = 'ecarts_acquittements';
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
