-- 108 : LA RÉPARTITION RANGÉE (PR AF3a, base seule : sans écran, sans porte nouvelle, sans outil d'assistant, sans appel à une IA).
-- Pour chaque facture affectée à la main (v_factures_affectees, 103), la base RANGE le résultat de v_affectation_lignes (100) dans la table affectations_reparties
-- (ex. facture de 100 € : 60 € chantier A, 40 € chantier B) et le REFAIT toute seule à chaque changement (chantier, bon, ligne, scan, décision, correction).
-- Les deux vues de chiffres qui lisaient le calcul (v_factures_destinations, v_depense_article_chantier, 103) lisent maintenant le rangé : mêmes chiffres, au centime,
-- sans recalcul à chaque lecture (mesuré en PR 1164 : 2,8 à 3,3 s pour une fiche de chantier quand toutes les factures sont affectées).
-- LA RÈGLE D'HÉRITAGE (« la ligne, sinon son bon, sinon la facture », partage en quantités, arrondi au centime) RESTE À UN SEUL ENDROIT : la vue v_affectation_lignes.
-- Ce fichier la LIT et range son résultat ; il ne la recopie jamais. Décision de Jérôme du 16/12/2026 : 7 informations par part (facture, rangée, ligne, où, chantier,
-- quantité, montant HT), pas les 19 colonnes de la vue.
-- PLAN : PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, APRÈS 100 ET 103 (sinon elle s'arrête : « 108 demande les migrations 100 et 103 »), jamais un rejeu
-- complet : sauvegarde avant, répétition à blanc avec scripts/108-avant.sql et scripts/108-apres.sql, une transaction, accord de Jérôme, maison pilote prévenue.
-- Elle ne demande AUCUNE des migrations 104 à 107.
--
-- Ce que fait ce fichier :
--   1. La table affectations_reparties (sept colonnes de données, mêmes noms et mêmes types que dans v_affectation_lignes, plus le socle), SANS journal automatique
--      (exception NOMMÉE : la source journalisée est affectations_achats ; le journal recopierait chaque rangée pour rien). Une rangée = une part EN VIGUEUR
--      (archive_le vide) ; une part qui change est archivée, la nouvelle est ajoutée (règle 6 : rien ne s'efface).
--   2. Le cadenas (ba_affectations_reparties_garde) : toute écriture hors de la fonction de rangement est refusée, propriétaire compris (detail repartition_hors_fonction).
--   3. UNE fonction de rangement, ranger_repartition_facture(facture) : verrou consultatif d'abord, puis « la facture est-elle affectée ? » ; si oui, lit
--      v_affectation_lignes UNE fois, archive les parts qui ne sont plus dans le calcul, ajoute celles qui manquent ; rend non_affectee, inchange ou range.
--      Plus ranger_repartitions() : toutes les factures affectées de l'espace (remplissage initial, réparation), propriétaire seul.
--   4. Sept déclencheurs APRÈS, PAR INSTRUCTION (tables de transition), un par table et par événement (D1 à D7, voir point 4) : le rangé est refait à CHAQUE changement.
--   5. v_factures_destinations (bras 2) et v_depense_article_chantier (bras 2) lisent le rangé ; texte de 103 recopié, lignes changées marquées « -- 108 ».
--      Rien d'autre n'est réécrit : v_affectation_lignes, v_affectation_endroits, v_factures_affectees inchangées (le futur écran lira v_affectation_lignes en direct).
--   6. La vue de contrôle v_affectations_reparties_ecarts : (calculé sauf rangé) + (rangé sauf calculé), sur les sept colonnes ; VIDE = tout est juste.
--   7. Le remplissage initial (ranger_repartitions() dans chaque espace), les droits, le registre, le mode d'emploi, le repère repartition_rangee().
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Installable SEULE, après 100 et 103 ; rejouable (le second passage n'écrit rien : chaque facture rend « inchange »).
--   (2) UNE ERREUR DE RANGEMENT REMONTE (décision de Jérôme du 16/12/2026) : l'écriture qui l'a déclenchée est annulée avec elle. Si un jour le rangement tombe en panne,
--       Relier, Changer de chantier, corriger une ligne et l'arrivée d'un nouveau scan sont REFUSÉS sur les factures déjà réparties, jusqu'à réparation ; les factures
--       neuves arrivent toujours. Cela déroge, en connaissance de cause, au principe d'AF1 « Relier et Changer de chantier ne doivent jamais casser » (100, point 9).
--       Quatre conditions, toutes tenues : (a) le chemin d'une facture NON affectée ne peut pas échouer : un verrou consultatif et une lecture d'index, droits donnés
--       à chaque rôle qui écrit (test AF3a.10 sous chaque rôle) ; (b) l'erreur porte errcode P0001, detail « repartition_non_rangee » et le message de la cause
--       (sauf un interblocage, une annulation ou un délai dépassé, rendus tels quels pour que l'appelant recommence) ; (c) la phrase pour Jérôme est dans la PR AF3a ;
--       (d) l'autre choix, NON retenu : pour les voies sans personne, attraper l'erreur et ne pas ranger (l'écriture passe, le chiffre reste faux jusqu'au contrôle) ;
--       à reprendre seulement quand le robot de surveillance des écarts existera (.github/A-FAIRE.md).
--   (3) ORDRE DES REJEUX : tout rejeu de 006, 036, 100 ou 103 va jusqu'à 108 DANS LA MÊME TRANSACTION. Après un rejeu de 006, 036 ou 103 seule, les deux vues relisent
--       le calcul lent, sans erreur. PLUS GRAVE : après un rejeu de 100 seule, n8n, les indicateurs et la lecture IA ne lisent plus v_affectation_lignes : leurs
--       écritures sur une facture AFFECTÉE sont refusées (erreur de droits) ; après un rejeu de 103 seule, la lecture IA ne lit plus v_factures_affectees (103 la lui
--       retire) : TOUTES ses écritures de factures sont refusées, factures neuves comprises, jusqu'au rejeu de 108. Après un rejeu de 007 : rejouer 100, 103 puis 108
--       (007 ne retire rien à la lecture IA, mais redonne ranger_repartitions() et la vue d'écarts à trois rôles). Prouvé par le test AF3a.12.
--   (4) LIMITES CONNUES : (a) un interblocage reste possible si une transaction écrit d'abord sans clé étrangère vers la facture puis insère sur la même facture
--       pendant qu'une personne l'affecte ; PostgreSQL le détecte, l'une des deux reçoit une erreur et recommence ; (b) les rangées archivées s'accumulent (règle 6 :
--       rien ne s'efface) ; une purge demande une décision de Jérôme (.github/A-FAIRE.md) ; (c) le remplissage initial range chaque facture affectée : avec beaucoup
--       de factures affectées, le lancer hors des heures de travail (mesuré : scripts/108-volume.sql) ; (d) le miroir du cadre « Chantier » (100) avale toute erreur :
--       une panne du rangement pendant son écriture annule seulement la ligne miroir, puis le déclencheur D2 relance le rangement et l'erreur remonte là ;
--       (e) un verrou consultatif par facture est gardé jusqu'à la fin de la transaction : un rangement en masse (remplissage, ordre en bloc) de N factures en tient
--       N à la fois ; au-delà de la table des verrous (environ max_locks_per_transaction × max_connections), PostgreSQL répond « out of shared memory » : l'erreur
--       remonte, rien de faux n'est écrit (10 000 passées sur un Mac ; non mesuré dans Cloud SQL : au besoin, ranger espace par espace ou par lots).
--   (5) Aucune fonction « security definer » : chaque rôle qui écrit une table des déclencheurs reçoit les droits de ranger (porte, robot_reflets, robot_lecture).
--       La lecture IA (robot_lecture) reçoit la lecture des vues de répartition (décision de Jérôme du 16/12/2026 : aucune information nouvelle, elle lit déjà
--       toutes les tables de dessous).
-- Retour arrière : scripts/108-revenir.sql (la table et ses rangées restent ; rejouer 108 les répare). scripts/103-revenir.sql et scripts/100-revenir.sql le jouent
-- d'abord quand 108 est installée.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_affectation_lignes') is null or to_regclass('public.affectations_achats') is null or to_regprocedure('public.affectation_achats()') is null
     or to_regclass('public.v_factures_affectees') is null or to_regclass('public.v_factures_destinations') is null
     or to_regclass('public.v_depense_article_chantier') is null or to_regclass('public.lignes_facture_corrigees') is null
     or to_regprocedure('public.espaces_connus()') is null or to_regprocedure('public.preparer_espaces()') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '108 demande les migrations 100 et 103 (affectations des factures, chiffres par parts)';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas (comme 100).
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La table : sept colonnes de données (mêmes noms, mêmes types que v_affectation_lignes), plus le socle
create table if not exists public.affectations_reparties (
  id uuid primary key default gen_random_uuid(),
  facture_id uuid not null,
  rangee text not null,                -- ligne | toute_la_facture | reste (la liste est celle de la vue : aucune contrainte ne la recopie)
  ligne_id uuid,                       -- la ligne en cours (rangée « ligne » seulement)
  ou text not null,                    -- chantier | stock | aucun | a_choisir (la liste est celle de la vue)
  chantier_id uuid,
  part_quantite numeric,
  part_montant_ht numeric
);
-- Sans journal automatique (exception nommée, test 01) : la source journalisée est affectations_achats ; ce rangé se refait à chaque changement.
select public.poser_socle('affectations_reparties', true, false);
select public.poser_listes_socle('affectations_reparties');
select public.poser_par_ou('affectations_reparties');
alter table public.affectations_reparties drop constraint if exists affectations_reparties_facture_fk;
alter table public.affectations_reparties add constraint affectations_reparties_facture_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
alter table public.affectations_reparties drop constraint if exists affectations_reparties_ligne_fk;
alter table public.affectations_reparties add constraint affectations_reparties_ligne_fk foreign key (espace_id, ligne_id) references public.lignes_facture_lues (espace_id, id);
alter table public.affectations_reparties drop constraint if exists affectations_reparties_chantier_fk;
alter table public.affectations_reparties add constraint affectations_reparties_chantier_fk foreign key (espace_id, chantier_id) references public.chantiers (espace_id, id);
comment on table public.affectations_reparties is 'La répartition RANGÉE d''une facture affectée à la main : une rangée par part en vigueur (la copie de v_affectation_lignes, sept informations). Résultat calculé, refait par la base à chaque changement ; jamais écrit par une personne.';
comment on column public.affectations_reparties.rangee is 'La sorte de rangée de v_affectation_lignes : ligne, toute_la_facture (facture sans ligne) ou reste (en-tête moins la somme des lignes).';
comment on column public.affectations_reparties.ligne_id is 'La ligne en cours (rangée « ligne » seulement).';
comment on column public.affectations_reparties.ou is 'Où va la part : chantier, stock, aucun, a_choisir (lu dans v_affectation_lignes).';
comment on column public.affectations_reparties.chantier_id is 'Le chantier de la part (ou = chantier seulement).';
comment on column public.affectations_reparties.part_quantite is 'La quantité de la part (lue dans v_affectation_lignes).';
comment on column public.affectations_reparties.part_montant_ht is 'Le montant HT de la part, au centime, au signe de l''en-tête (lu dans v_affectation_lignes ; vide si la ligne n''a pas de montant).';
-- Les index : tous partiels sur les rangées en vigueur (les sommes ne lisent jamais les rangées archivées).
-- (1) La lecture des chiffres (somme par facture et par endroit) : couvrant.
create index if not exists affectations_reparties_facture_idx on public.affectations_reparties (espace_id, facture_id, ou, chantier_id)
  include (part_montant_ht, rangee, ligne_id, part_quantite) where archive_le is null;
-- (2) Le filet : une part n'est rangée qu'une fois (vrai par construction : affecter_facture refuse deux parts pour la même destination, 100).
create unique index if not exists affectations_reparties_part_unique on public.affectations_reparties (espace_id, facture_id, rangee, ligne_id, ou, chantier_id)
  nulls not distinct where archive_le is null;
-- (3) La lecture « un chantier » (fiche d'un chantier) : gardé parce que scripts/108-volume.sql montre qu'il sert (plan de la lecture d'un chantier).
create index if not exists affectations_reparties_chantier_idx on public.affectations_reparties (espace_id, chantier_id, facture_id) where archive_le is null;

-- ------------------------------------------------------------------ 2. Le cadenas (déclencheur « ba_ » : lu après le socle)
-- Toute écriture hors de la fonction de rangement est refusée, propriétaire compris. Le drapeau de session app.affectation_rangement est posé par la fonction
-- seulement, le temps de ses écritures. Sous le drapeau : une insertion (rangée en vigueur), ou la pose du tampon d'archive sur une rangée en vigueur sans changer
-- aucune autre colonne. Les robots rangent aussi (n8n, la lecture IA) : seul le drapeau compte. Jamais de suppression (socle).
create or replace function public.affectations_reparties_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.affectation_rangement', true), '') <> '1' then
    raise exception 'affectations_reparties : la répartition est rangée par la base seule (jamais par une écriture directe)' using errcode = 'P0001', detail = 'repartition_hors_fonction';
  end if;
  if tg_op = 'UPDATE' then
    if old.archive_le is not null or new.archive_le is null
       or (new.facture_id, new.rangee, new.ligne_id, new.ou, new.chantier_id, new.part_quantite, new.part_montant_ht)
          is distinct from (old.facture_id, old.rangee, old.ligne_id, old.ou, old.chantier_id, old.part_quantite, old.part_montant_ht) then
      raise exception 'affectations_reparties : une part rangée ne se modifie pas (on l''archive et on en range une nouvelle)' using errcode = 'P0001', detail = 'repartition_hors_fonction';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ba_affectations_reparties_garde on public.affectations_reparties;
create trigger ba_affectations_reparties_garde before insert or update on public.affectations_reparties for each row execute function public.affectations_reparties_garde();

-- ------------------------------------------------------------------ 3. La fonction de rangement (droits de l'appelant, jamais « security definer »)
-- Rend non_affectee (la facture n'a aucune réponse « Où » d'une personne : rien n'est lu ni écrit), inchange (le rangé est déjà juste) ou range.
-- 1. Verrou consultatif d'abord, TOUJOURS, avant toute lecture (même forme que 104 et 107). JAMAIS de « for update » sur factures_identite ici : une insertion dans une
--    table liée (scan, ligne) tient déjà un verrou de clé partagé sur cette ligne ; deux écritures en même temps sur la même facture se bloqueraient l'une l'autre.
-- 2. Puis « la facture est-elle affectée ? » (requête lancée APRÈS le verrou : elle voit ce que la transaction d'avant vient de valider ; sans cela, une correction de
--    ligne faite pendant le PREMIER geste d'affectation ne serait rangée par aucune des deux transactions).
-- 3. v_affectation_lignes lue UNE fois (sept colonnes, cet espace), gardée en JSON le temps de la fonction (les montants restent des numeric exacts).
-- 4. Archive d'abord les parts en vigueur qui ne sont plus dans le calcul (clé, quantité ou montant différents, « is not distinct from »), insère ensuite celles qui
--    manquent (cet ordre respecte l'index unique). Rien n'a changé : rien n'est écrit.
-- Toute erreur remonte avec detail repartition_non_rangee (en-tête, point 2), sauf interblocage, annulation et délai dépassé (rendus tels quels).
create or replace function public.ranger_repartition_facture(p_facture_id uuid) returns text
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_espace text := public.espace_courant();
  v_calc jsonb; v_archivees integer := 0; v_ajoutees integer := 0;
  v_etat text; v_message text; v_detail text;
begin
  begin
    perform pg_advisory_xact_lock(hashtextextended('affectations_reparties|' || coalesce(v_espace, '') || '|' || coalesce(p_facture_id::text, ''), 0));
    if p_facture_id is null or not exists (select 1 from public.v_factures_affectees m where m.facture_id = p_facture_id) then
      return 'non_affectee';
    end if;
    -- Relecture Fable : sans espace posé, ou dans un autre espace que celui de la facture (un superutilisateur passe outre la sécurité par ligne), le calcul
    -- ci-dessous serait vide et le rangé deviendrait faux en silence : on refuse.
    if v_espace is null or not exists (select 1 from public.factures_identite i where i.id = p_facture_id and i.espace_id = v_espace) then
      raise exception 'Répartition : la facture % n''est pas dans l''espace posé (%)', p_facture_id, coalesce(v_espace, 'aucun') using errcode = 'P0001';
    end if;
    -- « espace_id = l'espace posé » dit en clair : un superutilisateur ne passe pas par la sécurité par ligne (comme 078).
    select coalesce(jsonb_agg(jsonb_build_object('rangee', v.rangee, 'ligne_id', v.ligne_id, 'ou', v.ou, 'chantier_id', v.chantier_id,
                                                 'part_quantite', v.part_quantite, 'part_montant_ht', v.part_montant_ht)), '[]'::jsonb)
      into v_calc
      from public.v_affectation_lignes v
     where v.facture_id = p_facture_id and v.espace_id = v_espace;
    perform set_config('app.affectation_rangement', '1', true);
    update public.affectations_reparties r set archive_le = now()
     where r.facture_id = p_facture_id and r.espace_id = v_espace and r.archive_le is null
       and not exists (select 1 from jsonb_to_recordset(v_calc) c(rangee text, ligne_id uuid, ou text, chantier_id uuid, part_quantite numeric, part_montant_ht numeric)
                        where c.rangee is not distinct from r.rangee and c.ligne_id is not distinct from r.ligne_id and c.ou is not distinct from r.ou
                          and c.chantier_id is not distinct from r.chantier_id and c.part_quantite is not distinct from r.part_quantite
                          and c.part_montant_ht is not distinct from r.part_montant_ht);
    get diagnostics v_archivees = row_count;
    insert into public.affectations_reparties (facture_id, rangee, ligne_id, ou, chantier_id, part_quantite, part_montant_ht)
    select p_facture_id, c.rangee, c.ligne_id, c.ou, c.chantier_id, c.part_quantite, c.part_montant_ht
      from jsonb_to_recordset(v_calc) c(rangee text, ligne_id uuid, ou text, chantier_id uuid, part_quantite numeric, part_montant_ht numeric)
     where not exists (select 1 from public.affectations_reparties r
                        where r.facture_id = p_facture_id and r.espace_id = v_espace and r.archive_le is null
                          and c.rangee is not distinct from r.rangee and c.ligne_id is not distinct from r.ligne_id and c.ou is not distinct from r.ou
                          and c.chantier_id is not distinct from r.chantier_id and c.part_quantite is not distinct from r.part_quantite
                          and c.part_montant_ht is not distinct from r.part_montant_ht);
    get diagnostics v_ajoutees = row_count;
    perform set_config('app.affectation_rangement', '', true);
    return case when v_archivees + v_ajoutees = 0 then 'inchange' else 'range' end;
  exception when others then
    perform set_config('app.affectation_rangement', '', true);
    get stacked diagnostics v_etat = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail;
    -- Interblocage, sérialisation, verrou non obtenu, annulation, délai dépassé : rendus tels quels (l'appelant recommence).
    if v_etat like '40%' or v_etat in ('55P03', '57014') or v_detail = 'repartition_non_rangee' then
      raise;
    end if;
    raise exception 'La répartition de la facture n''a pas pu être rangée (%) : l''écriture est annulée', v_message
      using errcode = 'P0001', detail = 'repartition_non_rangee', hint = 'cause : ' || v_etat || ' ; facture ' || coalesce(p_facture_id::text, '?');
  end;
end $$;

-- Toutes les factures affectées de l'espace posé (remplissage initial, réparation). Rend le nombre de factures changées. Propriétaire seul (droits plus bas).
create or replace function public.ranger_repartitions() returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_f uuid; v_n integer := 0; v_espace text := public.espace_obligatoire();
begin
  for v_f in select m.facture_id from public.v_factures_affectees m join public.factures_identite i on i.id = m.facture_id
              where i.espace_id = v_espace order by m.facture_id loop
    if public.ranger_repartition_facture(v_f) = 'range' then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;

-- ------------------------------------------------------------------ 4. Les déclencheurs : le rangé est refait à CHAQUE changement
-- Tous APRÈS, PAR INSTRUCTION (tables de transition), une fois par facture distincte touchée par l'instruction. PostgreSQL interdit, avec une table de transition, la
-- liste « update of » et deux événements dans un même déclencheur : un déclencheur par événement.
--   D1 affectations_achats (insertion) : toute réponse « Où » (affecter_facture, le miroir du cadre, valider_cases_ia de 104 par affecter_facture) ; une réponse « Quoi »
--      déclenche aussi et rend « inchange ».
--   D2 factures_identite (mise à jour) : le chantier du cadre lu en direct ; il compare lui-même l'ancien et le nouveau chantier_id et, si aucun n'a changé, sort SANS
--      rien lire ni verrouiller. L'INSERTION n'a pas de déclencheur (une facture neuve n'est jamais affectée).
--   D3 lignes_facture_lues (insertion ; mise à jour : tampon d'archive) ; D4 lignes_facture_corrigees (insertion ; mise à jour) ;
--   D5 factures_scans (insertion) ; D6 factures_decisions (insertion) ; D7 factures_corrections (insertion) : ces trois tables sont en ajout seul.
--   lignes_facture_articles n'en a pas (jointure seule de lignes_facture_detail, aucune colonne reprise, au plus un lien en cours par ligne : index unique
--   lignes_facture_articles_un_en_cours, 004) : test AF3a.6.
-- ORDRE AVEC LE MIROIR : PostgreSQL lance les déclencheurs APRÈS par ligne (dont zy_affectation_miroir_chantier et zz_socle_journal) AVANT les déclencheurs APRÈS par
-- instruction : D2 voit donc la ligne miroir (test AF3a.3). L'insertion faite PAR le miroir lance D1 à l'intérieur du bloc du miroir, qui avale toute erreur
-- (100, point 9) : une panne du rangement à cet endroit annule seulement la ligne miroir, puis D2 relance le rangement et l'erreur remonte là.
create or replace function public.repartition_apres_ajout() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_f uuid;
begin
  for v_f in select distinct n.facture_id from nouvelles n where n.facture_id is not null order by 1 loop   -- ordre fixe : verrous pris dans le même ordre
    perform public.ranger_repartition_facture(v_f);
  end loop;
  return null;
end $$;

create or replace function public.repartition_apres_modification() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_f uuid;
begin
  for v_f in select n.facture_id from nouvelles n where n.facture_id is not null union select o.facture_id from anciennes o where o.facture_id is not null order by 1 loop
    perform public.ranger_repartition_facture(v_f);
  end loop;
  return null;
end $$;

create or replace function public.repartition_apres_identite() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_f uuid;
begin
  for v_f in select n.id from nouvelles n join anciennes o on o.id = n.id where n.chantier_id is distinct from o.chantier_id order by 1 loop
    perform public.ranger_repartition_facture(v_f);
  end loop;
  return null;
end $$;

drop trigger if exists zz_repartition_d1_ajout on public.affectations_achats;
create trigger zz_repartition_d1_ajout after insert on public.affectations_achats referencing new table as nouvelles
  for each statement execute function public.repartition_apres_ajout();
drop trigger if exists zz_repartition_d2_modification on public.factures_identite;
create trigger zz_repartition_d2_modification after update on public.factures_identite referencing old table as anciennes new table as nouvelles
  for each statement execute function public.repartition_apres_identite();
drop trigger if exists zz_repartition_d3_ajout on public.lignes_facture_lues;
create trigger zz_repartition_d3_ajout after insert on public.lignes_facture_lues referencing new table as nouvelles
  for each statement execute function public.repartition_apres_ajout();
drop trigger if exists zz_repartition_d3_modification on public.lignes_facture_lues;
create trigger zz_repartition_d3_modification after update on public.lignes_facture_lues referencing old table as anciennes new table as nouvelles
  for each statement execute function public.repartition_apres_modification();
drop trigger if exists zz_repartition_d4_ajout on public.lignes_facture_corrigees;
create trigger zz_repartition_d4_ajout after insert on public.lignes_facture_corrigees referencing new table as nouvelles
  for each statement execute function public.repartition_apres_ajout();
drop trigger if exists zz_repartition_d4_modification on public.lignes_facture_corrigees;
create trigger zz_repartition_d4_modification after update on public.lignes_facture_corrigees referencing old table as anciennes new table as nouvelles
  for each statement execute function public.repartition_apres_modification();
drop trigger if exists zz_repartition_d5_ajout on public.factures_scans;
create trigger zz_repartition_d5_ajout after insert on public.factures_scans referencing new table as nouvelles
  for each statement execute function public.repartition_apres_ajout();
drop trigger if exists zz_repartition_d6_ajout on public.factures_decisions;
create trigger zz_repartition_d6_ajout after insert on public.factures_decisions referencing new table as nouvelles
  for each statement execute function public.repartition_apres_ajout();
drop trigger if exists zz_repartition_d7_ajout on public.factures_corrections;
create trigger zz_repartition_d7_ajout after insert on public.factures_corrections referencing new table as nouvelles
  for each statement execute function public.repartition_apres_ajout();

-- ------------------------------------------------------------------ 5. Les deux vues de chiffres lisent le rangé (texte de 103 recopié, lignes changées marquées « -- 108 »)
-- Bras 2 : la somme des parts EN VIGUEUR par endroit et nb_destinations, lus dans affectations_reparties (elle ne contient que les factures de v_factures_affectees :
-- le filtre « facture_id in v_factures_affectees » de 103 n'est plus utile). Pas de fonction fenêtre (critère AF2.12). Une somme dont toutes les parts sont vides
-- reste VIDE (jamais 0).
create or replace view public.v_factures_destinations with (security_invoker = true) as
select i.id as facture_id,
       (case when i.chantier_id is null then 'a_choisir' else 'chantier' end)::text as ou,
       i.chantier_id,
       null::numeric as part_montant_ht,
       true as entiere,
       1::integer as nb_destinations
  from public.factures_identite i
 where not exists (select 1 from public.v_factures_affectees m where m.facture_id = i.id)
union all
select g.facture_id,
       g.ou::text,
       g.chantier_id,
       g.montant::numeric,
       false,
       n.nb::integer
  from (select v.facture_id, v.ou, v.chantier_id, sum(v.part_montant_ht) as montant
          from public.affectations_reparties v  -- 108 : la répartition rangée
         where v.archive_le is null  -- 108 : les parts en vigueur
         group by v.facture_id, v.ou, v.chantier_id) g
  join (select e.facture_id, count(*) as nb
          from (select distinct v.facture_id, v.ou, v.chantier_id
                  from public.affectations_reparties v  -- 108 : la répartition rangée
                 where v.archive_le is null) e  -- 108 : les parts en vigueur
         group by e.facture_id) n on n.facture_id = g.facture_id;
comment on view public.v_factures_destinations is 'Où va chaque facture : une rangée par endroit (chantier, stock, aucun, a_choisir). entiere = vrai : toute la facture sur le chantier de la fiche, au montant de la vue qui compte (l''ancien calcul) ; sinon part_montant_ht = la somme de ses parts (la répartition rangée, 108), au signe de l''en-tête.';

-- Bras 2 : les lignes jointes à leurs parts RANGÉES (en vigueur, rangee = ligne, même condition p.ligne_id = l.id).
create or replace view public.v_depense_article_chantier WITH (security_invoker='true') AS
 SELECT x.chantier_id,  -- 103
    c.nom AS chantier,
    ar.id AS article_reference_id,
    ar.nom AS article_reference,
        CASE
            WHEN (ar.id IS NULL) THEN af.id
            ELSE NULL::uuid
        END AS article_fournisseur_id,
        CASE
            WHEN (ar.id IS NULL) THEN af.designation
            ELSE NULL::text
        END AS designation_fournisseur,
    count(DISTINCT x.ligne_id) AS nb_lignes,  -- 103 : une ligne partagée sur deux chantiers compte une fois dans chacun (sans partage : count(*))
    sum(
        CASE
            WHEN (x.type_document = 'avoir'::text) THEN ((- x.montant_ht) * x.signe_lignes)  -- 103 : bras 1, COALESCE(NULLIF(sign(f.lignes_somme_ht), 0), 1) ; bras 2, 1
            ELSE x.montant_ht
        END) AS depense_ht,
    sum(
        CASE
            WHEN (ar.id IS NULL) THEN NULL::numeric
            WHEN (x.type_document = 'avoir'::text) THEN ((- (x.quantite / r.coefficient)) * x.signe_quantite)  -- 103 : quantité de la part (bras 2)
            ELSE (x.quantite / r.coefficient)
        END) AS quantite_unite_reference
   FROM ((((( SELECT f.chantier_id, l.id AS ligne_id, l.article_fournisseur_id, l.montant_ht, l.quantite, f.type_document,  -- 103 : bras 1, l'ancien calcul
                COALESCE(NULLIF(sign(f.lignes_somme_ht), (0)::numeric), (1)::numeric) AS signe_lignes,
                COALESCE(NULLIF(sign(f.lignes_somme_ht), (0)::numeric), (1)::numeric) AS signe_quantite
               FROM (public.lignes_facture l
                 JOIN public.factures f ON (((f.id = l.facture_id) AND (f.statut = 'acceptee'::public.statut_facture) AND (NOT (EXISTS ( SELECT 1 FROM public.v_factures_test t WHERE (t.facture_id = f.id)))))))  -- 036
              WHERE (NOT (EXISTS ( SELECT 1 FROM public.v_factures_affectees m WHERE (m.facture_id = f.id))))
            UNION ALL
             SELECT p.chantier_id, l.id AS ligne_id, l.article_fournisseur_id, p.part_montant_ht, p.part_quantite, f.type_document,  -- 103 : bras 2, une rangée par part
                (1)::numeric AS signe_lignes,
                COALESCE(NULLIF(sign(f.lignes_somme_ht), (0)::numeric), (1)::numeric) AS signe_quantite
               FROM ((public.lignes_facture l
                 JOIN public.factures f ON (((f.id = l.facture_id) AND (f.statut = 'acceptee'::public.statut_facture) AND (NOT (EXISTS ( SELECT 1 FROM public.v_factures_test t WHERE (t.facture_id = f.id)))))))  -- 036
                 JOIN public.affectations_reparties p ON (((p.facture_id = f.id) AND (p.rangee = 'ligne'::text) AND (p.ligne_id = l.id) AND (p.archive_le IS NULL))))) x  -- 108 : les parts rangées, en vigueur ; plus de filtre v_factures_affectees (seules ses factures ont des parts, contrôlé par la vue des écarts)
     LEFT JOIN public.chantiers c ON ((c.id = x.chantier_id)))  -- 103
     LEFT JOIN public.articles_fournisseur af ON ((af.id = x.article_fournisseur_id)))  -- 103
     LEFT JOIN public.rapprochements_articles r ON (((r.article_fournisseur_id = af.id) AND (r.valide_le IS NOT NULL))))
     LEFT JOIN public.articles_reference ar ON ((ar.id = r.article_reference_id)))
  GROUP BY x.chantier_id, c.nom, ar.id, ar.nom,  -- 103
        CASE
            WHEN (ar.id IS NULL) THEN af.id
            ELSE NULL::uuid
        END,
        CASE
            WHEN (ar.id IS NULL) THEN af.designation
            ELSE NULL::text
        END;

-- ------------------------------------------------------------------ 6. La vue de contrôle : VIDE = rangé et calculé identiques, au centime
-- (calculé sauf rangé) : sens = manque ; (rangé sauf calculé) : sens = en_trop. Calculé = v_affectation_lignes pour les factures de v_factures_affectees ; rangé = les
-- parts en vigueur (une part rangée pour une facture qui ne serait pas affectée sort « en_trop »). « except all » : les doublons comptent.
create or replace view public.v_affectations_reparties_ecarts with (security_invoker = true) as
select 'manque'::text as sens, x.facture_id, x.rangee, x.ligne_id, x.ou, x.chantier_id, x.part_quantite, x.part_montant_ht
  from (select v.facture_id, v.rangee, v.ligne_id, v.ou, v.chantier_id, v.part_quantite, v.part_montant_ht
          from public.v_affectation_lignes v
         where v.facture_id in (select m.facture_id from public.v_factures_affectees m)
        except all
        select r.facture_id, r.rangee, r.ligne_id, r.ou, r.chantier_id, r.part_quantite, r.part_montant_ht
          from public.affectations_reparties r
         where r.archive_le is null) x
union all
select 'en_trop'::text, y.facture_id, y.rangee, y.ligne_id, y.ou, y.chantier_id, y.part_quantite, y.part_montant_ht
  from (select r.facture_id, r.rangee, r.ligne_id, r.ou, r.chantier_id, r.part_quantite, r.part_montant_ht
          from public.affectations_reparties r
         where r.archive_le is null
        except all
        select v.facture_id, v.rangee, v.ligne_id, v.ou, v.chantier_id, v.part_quantite, v.part_montant_ht
          from public.v_affectation_lignes v
         where v.facture_id in (select m.facture_id from public.v_factures_affectees m)) y;
comment on view public.v_affectations_reparties_ecarts is 'Contrôle de la répartition rangée : les parts calculées absentes du rangé (manque) et les parts rangées absentes du calcul (en_trop). Vide = tout est juste, au centime.';

-- ------------------------------------------------------------------ 7. Le repère lu par le serveur et par les retours arrière : « cette base range la répartition »
create or replace function public.repartition_rangee() returns boolean language sql immutable parallel safe as $$ select true $$;

-- ------------------------------------------------------------------ 8. Les droits, rôle par rôle (refaits à CHAQUE passage ; 007 redonne tout à porte, n8n et indicateurs)
-- Rôles qui écrivent une table des déclencheurs (relevé au catalogue, test AF3a.10) : porte, robot_reflets (n8n), robot_lecture (lecture IA). Chacun doit pouvoir ranger.
revoke all on public.affectations_reparties from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert, update on public.affectations_reparties to porte, robot_reflets;   -- le cadenas refuse tout ce qui ne vient pas de la fonction
grant select on public.affectations_reparties to indicateurs;                           -- les vues de chiffres (security_invoker) vérifient toute la chaîne
grant select, insert on public.affectations_reparties to robot_lecture;
grant update (archive_le) on public.affectations_reparties to robot_lecture;            -- le rangement n'écrit que le tampon d'archive (modèle 058)
revoke all on public.v_affectations_reparties_ecarts from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_affectations_reparties_ecarts to porte;
-- La lecture IA (décision de Jérôme du 16/12/2026) : ce que la chaîne du rangement lit (aucune information nouvelle : elle lit déjà les tables de dessous, test 60).
-- Elle a déjà execute sur corrections_entete_dernieres (074), ligne_facture_est_vide et designation_est_vide (075), espace_courant() (058) : vérifié au catalogue (test AF3a.10).
grant select on public.v_factures_affectees, public.v_affectation_lignes, public.factures to robot_lecture;
do $$
declare f record;
begin
  -- Toutes les fonctions de ce fichier : retirées à tout le monde (007 rend « execute » à porte, n8n et indicateurs), puis rendues une à une.
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace
              and p.proname in ('ranger_repartition_facture', 'ranger_repartitions', 'affectations_reparties_garde', 'repartition_apres_ajout', 'repartition_apres_modification',
                                'repartition_apres_identite', 'repartition_rangee') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f.sig);
  end loop;
end $$;
-- Ranger une facture : chaque rôle qui écrit une table des déclencheurs (sans effet si rien n'a changé).
grant execute on function public.ranger_repartition_facture(uuid) to porte, robot_reflets, robot_lecture;
-- Les fonctions de déclencheur et le cadenas (un déclencheur se lance sans le droit « exécuter » ; même usage que 100) : porte et n8n.
grant execute on function public.affectations_reparties_garde() to porte, robot_reflets;
grant execute on function public.repartition_apres_ajout() to porte, robot_reflets;
grant execute on function public.repartition_apres_modification() to porte, robot_reflets;
grant execute on function public.repartition_apres_identite() to porte, robot_reflets;
grant execute on function public.repartition_rangee() to porte;
-- ranger_repartitions() (toute la base) : à PERSONNE (propriétaire seul).

-- ------------------------------------------------------------------ 9. Le registre, les listes, le mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('affectations_reparties', 'source', null, null, false,
   'La répartition d''une facture affectée à la main, une rangée par part (où, chantier, quantité, montant) : résultat calculé, refait par la base à chaque changement ; jamais écrit par une personne.',
   'Une part en vigueur au plus par facture, rangée, ligne et destination (index unique partiel) ; les parts archivées gardent l''histoire.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_liste_tables_journal();
select public.poser_id_fige('affectations_reparties');
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'La répartition d''une facture est rangée par la base, depuis les réponses posées sur la fiche de la facture.'
 where objet = 'affectations_reparties';
-- Ce que le cadenas refuse, le mode d'emploi le dit (le test 14 compare les deux) : aucune colonne ne se modifie (résultat calculé).
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select 'affectations_reparties', c, 'calcule', 'non', 'La répartition est calculée par la base depuis les réponses posées sur la fiche de la facture : elle ne se modifie pas.', true
  from unnest(array['facture_id', 'rangee', 'ligne_id', 'ou', 'chantier_id', 'part_quantite', 'part_montant_ht', 'archive_le']) c
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();

-- ------------------------------------------------------------------ 10. Le remplissage initial : chaque espace, l'un après l'autre (la sécurité par ligne forcée vaut aussi pour le propriétaire)
-- Rejouable : au second passage, chaque facture rend « inchange » et rien n'est écrit. Il trouve aussi les factures déjà affectées avant 108 (104 : valider_cases_ia).
do $$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), ''); v_n integer;
begin
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    v_n := public.ranger_repartitions();
    if v_n > 0 then raise notice '108 : espace %, % facture(s) rangée(s)', v_e, v_n; end if;
  end loop;
  perform set_config('app.espace_id', v_avant, true);
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
