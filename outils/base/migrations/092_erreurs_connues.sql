-- 092 : le REGISTRE des erreurs connues de la lecture IA (boucle de rétroaction, PR R-B1 : la base seulement ; aucun code JavaScript, aucun outil, aucun écran, aucun appel à une IA).
-- PLAN : pas encore installée. Installation SEULE, par son fichier, après 091 (déjà en production) : sauvegarde avant, répétition à blanc, une transaction, accord de Jérôme, chaque espace.
-- Elle ne dépend QUE de 091 (donc de 036, 074 et 075) et des rôles robot_courrier (054) et robot_lecture (058). Elle NE dépend PAS de 088, 089 ni 090 : un rejeu complet des migrations poserait 088
-- aussi, ne pas l'utiliser tant que 088 n'a pas l'accord de Jérôme. Aucun objet existant n'est modifié ni lu en écriture (aucun déclencheur posé sur une table de 091, aucun index sur une table
-- existante, aucune fonction « security definer », acteurs_sans_personne() et est_par_ou_valide() non touchées) ; aucune ligne existante n'est lue ni réécrite.
--
-- Ce que fait ce fichier :
--   1. Trois tables neuves, en AJOUT SEUL :
--        - erreurs_connues : un motif (E1, E2…) = un type de lecture + un champ (+ un fournisseur facultatif) ; numérotation sans trou, posée par la base ;
--        - erreurs_connues_journal : les gestes (correctif noté, réapparue, rouverte, classée sans suite), gardés pour toujours ; les CYCLES sont les lignes de ce journal ;
--        - erreurs_connues_ecarts : le rattachement d'un écart de lecture à un motif, à la main (une proposition de l'IA ne l'écrase jamais ; aucune porte n'en propose encore).
--   2. Trois vues (security_invoker) : v_erreurs_connues_correctifs (le correctif en vigueur), v_erreurs_connues_cas (un rattachement courant et son écart, avec UNE définition d'un « retour »),
--      v_erreurs_connues_etat (une ligne par erreur, avec son statut CALCULÉ à chaque lecture : ouverte, corrigée, réapparue, classée sans suite). Elles LISENT v_ecarts_lecture (091) :
--      la date de lecture et ce qui compte comme « lecture » ont UNE seule définition, celle de 091 ; ce fichier ne la recalcule jamais.
--   3. La trace de la réapparition : erreurs_constater_reapparition(erreur) écrit UN geste « reapparue » par cycle ; deux déclencheurs l'appellent (rattachement d'un écart, correctif noté).
--   4. Les cadenas (voie, personne, machine à états, listes fermées, numérotation, verrou par erreur, index unique « un seul geste reapparue par cycle ») et les droits.
-- Règle de récidive, UNE définition : un écart « L'IA s'est trompée » (compte_dans_taux, 091) dont le JOUR de lecture (Paris) est postérieur ou égal au jour de mise en ligne du correctif en vigueur
-- est un « retour » ; une erreur qui a un retour est « réapparue ». Le statut est calculé à la lecture ; le geste « reapparue » n'en est que la TRACE (il peut avoir du retard : voir plus bas).
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Installable SEULE, après 091 : son fichier, jamais un rejeu complet (088 est absente de la production).
--   (2) Un rejeu de 007 redonne select, insert et update sur les tables, select sur les vues et execute sur les fonctions à porte, robot_reflets et indicateurs : rejouer 092 ensuite (ses « revoke » reprennent tout).
--   (3) Après tout rejeu de 007 : rejouer 091 PUIS 092.
--   (4) Une future migration qui change les colonnes de v_ecarts_lecture sera BLOQUÉE par les vues de ce fichier : elle devra les retirer puis les remettre.
--   (5) scripts/091-revenir.sql joué alors que 092 est installée : le registre répondra « non installé » (droit refusé sur v_ecarts_lecture).
--   (6) Les fonctions et déclencheurs de ce fichier sont volatiles (défaut), jamais « stable » : une fonction stable ne verrait pas la ligne que la commande vient d'ajouter.
--   (7) La trace d'une réapparition peut avoir du retard (statut juste, geste absent) jusqu'au prochain geste sur l'erreur : facture de test démarquée ou fournisseur d'essai décoché, écart repassé
--       de « Autre » à « L'IA s'est trompée » (091 n'a aucun déclencheur : décision prise seul).
--   (8) Le journal automatique du socle (zz_socle_journal) recopie les valeurs dans journal_modifications, lisible par robot_reflets (n8n) seulement : « aucun droit pour n8n » ne vaut que pour les
--       tables, les vues et les fonctions (décision prise seul, comme 091).
-- Rejouable. Retour arrière : scripts/092-revenir.sql (aucune ligne n'est effacée). Mesure du volume : scripts/092-volume.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_ecarts_lecture') is null or to_regclass('public.ecarts_lecture') is null or to_regclass('public.ecarts_causes') is null
     or to_regclass('public.factures_corrections') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '092 demande la migration 091 (donc 036, 074 et 075) et les rôles robot_courrier (054) et robot_lecture (058)';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. erreurs_connues
create table if not exists public.erreurs_connues (
  id uuid primary key default gen_random_uuid(),
  numero integer not null,                                                              -- E1, E2… posé par la base (déclencheur bb_), sans trou ni réutilisation
  libelle text not null,
  type_lecture text not null,
  champ text not null,
  entite_id text,                                                                       -- facultatif : le fournisseur visé ; vide = tous
  detectee_le date not null default ((now() at time zone 'Europe/Paris')::date)         -- jour de détection (Paris)
);
select public.poser_socle('erreurs_connues');
select public.poser_listes_socle('erreurs_connues');
select public.poser_par_ou('erreurs_connues');
comment on table public.erreurs_connues is 'Le registre des erreurs connues de la lecture de l''IA : un motif = un type de lecture + un champ (+ un fournisseur facultatif). Ajout seul ; ses gestes sont dans erreurs_connues_journal, ses cas dans erreurs_connues_ecarts ; son état (ouverte, corrigée, réapparue, classée) est calculé par la vue v_erreurs_connues_etat.';
comment on column public.erreurs_connues.numero is 'Le numéro de l''erreur (E1, E2…), posé par la base sans trou ni réutilisation, par espace ; un numéro donné par l''appelant est écrasé.';
comment on column public.erreurs_connues.libelle is 'Le nom de l''erreur, 1 à 200 caractères, sans espace de bord ni caractère de contrôle.';
comment on column public.erreurs_connues.type_lecture is 'Le genre de lecture, d''une liste fermée IDENTIQUE à celle d''ecarts_lecture (facture_achat).';
comment on column public.erreurs_connues.champ is 'Le champ lu de travers, d''une liste fermée IDENTIQUE à celle d''ecarts_lecture.';
comment on column public.erreurs_connues.entite_id is 'Facultatif : le fournisseur visé (1 à 80 caractères) ; vide = tous. Contrôlé au rattachement d''un écart seulement.';
comment on column public.erreurs_connues.detectee_le is 'Le jour (de Paris) où l''erreur a été détectée ; ni dans le futur ni avant 2020 ; peut être donné pour une saisie après coup.';

select public.poser_contrainte_liste('erreurs_connues', 'erreurs_connues_type_liste', 'type_lecture = any (array[''facture_achat''])');
select public.poser_contrainte_liste('erreurs_connues', 'erreurs_connues_champ_liste',
  '(type_lecture = ''facture_achat'' and champ = any (array[''fournisseur'', ''numero'', ''date_facture'', ''montant_ht'', ''montant_tva'', ''montant_ttc'', ''type_document'', ''siren'', '
  || '''ligne_reference'', ''ligne_designation'', ''ligne_quantite'', ''ligne_unite'', ''ligne_prix_unitaire_ht'', ''ligne_remise_pct'', ''ligne_montant_ht'', ''ligne_taux_tva'']))');
select public.poser_contrainte_liste('erreurs_connues', 'erreurs_connues_texte_liste',
  'char_length(libelle) >= 1 and char_length(libelle) <= 200 and libelle = btrim(libelle) and libelle !~ ''[[:cntrl:]]'' '
  || 'and (entite_id is null or (char_length(entite_id) >= 1 and char_length(entite_id) <= 80 and entite_id = btrim(entite_id) and entite_id !~ ''[[:cntrl:]]''))');
create unique index if not exists erreurs_connues_numero_un on public.erreurs_connues (espace_id, numero);
create index if not exists erreurs_connues_type_champ_idx on public.erreurs_connues (espace_id, type_lecture, champ);

drop trigger if exists erreurs_connues_ajout_seul on public.erreurs_connues;
create trigger erreurs_connues_ajout_seul before update on public.erreurs_connues for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 2. erreurs_connues_journal
create table if not exists public.erreurs_connues_journal (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                                            -- ordre SÛR : le dernier geste = l'ordre le plus grand
  erreur_id uuid not null,
  geste text not null,                                                                  -- liste fermée plus bas
  cycle integer not null,                                                               -- posé par la base (déclencheur bb_), jamais donné par l'appelant
  correctif_type text,                                                                  -- liste fermée : seulement avec correctif_note
  correctif_ref text,                                                                   -- facultatif, seulement avec correctif_note
  description text,
  mis_en_ligne_le date                                                                  -- le jour où le correctif tourne en PRODUCTION, facultatif, seulement avec correctif_note
);
select public.poser_socle('erreurs_connues_journal');
select public.poser_listes_socle('erreurs_connues_journal');
select public.poser_par_ou('erreurs_connues_journal');
alter table public.erreurs_connues_journal drop constraint if exists erreurs_connues_journal_erreur_fk;
alter table public.erreurs_connues_journal add constraint erreurs_connues_journal_erreur_fk foreign key (espace_id, erreur_id) references public.erreurs_connues (espace_id, id);
comment on table public.erreurs_connues_journal is 'Les gestes sur une erreur connue (correctif noté, réapparue, rouverte, classée sans suite) : ajout seul, gardés pour toujours. Les cycles d''une erreur sont les lignes de ce journal ; le dernier geste est la ligne d''ordre le plus grand.';
comment on column public.erreurs_connues_journal.ordre is 'Ordre sûr (identité de la base) : le dernier geste d''une erreur est la ligne d''ordre le plus grand.';
comment on column public.erreurs_connues_journal.erreur_id is 'L''erreur connue concernée (même espace).';
comment on column public.erreurs_connues_journal.geste is 'correctif_note, reapparue, rouverte ou classee_sans_suite (liste fermée). Pas de geste « ouverte » : l''état ouvert est l''absence de correctif.';
comment on column public.erreurs_connues_journal.cycle is 'Le cycle, posé par la base : 1 + le nombre de gestes reapparue de cette erreur, y compris celui-ci.';
comment on column public.erreurs_connues_journal.correctif_type is 'Seulement avec correctif_note : code, regle_livre ou autre (liste fermée).';
comment on column public.erreurs_connues_journal.correctif_ref is 'Seulement avec correctif_note, facultatif : la référence du correctif (1 à 80 caractères).';
comment on column public.erreurs_connues_journal.description is 'Obligatoire avec correctif_note, facultative avec rouverte et classee_sans_suite, nulle avec reapparue (1 à 300 caractères).';
comment on column public.erreurs_connues_journal.mis_en_ligne_le is 'Seulement avec correctif_note, facultatif : le jour où le correctif tourne en production (pas la fusion). Ni dans le futur, ni avant 2020, ni avant celui du cycle précédent. Sans date, l''erreur n''est jamais « corrigée ».';

select public.poser_contrainte_liste('erreurs_connues_journal', 'erreurs_connues_journal_geste_liste', 'geste = any (array[''correctif_note'', ''reapparue'', ''rouverte'', ''classee_sans_suite''])');
select public.poser_contrainte_liste('erreurs_connues_journal', 'erreurs_connues_journal_correctif_type_liste', 'correctif_type = any (array[''code'', ''regle_livre'', ''autre''])');
select public.poser_contrainte_liste('erreurs_connues_journal', 'erreurs_connues_journal_coherence',
  '((geste = ''correctif_note'' and correctif_type is not null and description is not null) '
  || 'or (geste <> ''correctif_note'' and correctif_type is null and correctif_ref is null and mis_en_ligne_le is null)) and (geste <> ''reapparue'' or description is null)');
select public.poser_contrainte_liste('erreurs_connues_journal', 'erreurs_connues_journal_texte_liste',
  '(description is null or (char_length(description) >= 1 and char_length(description) <= 300 and description = btrim(description) and description !~ ''[[:cntrl:]]'')) '
  || 'and (correctif_ref is null or (char_length(correctif_ref) >= 1 and char_length(correctif_ref) <= 80 and correctif_ref = btrim(correctif_ref) and correctif_ref !~ ''[[:cntrl:]]''))');
create unique index if not exists erreurs_connues_journal_reapparue_un on public.erreurs_connues_journal (espace_id, erreur_id, cycle) where geste = 'reapparue';
create index if not exists erreurs_connues_journal_erreur_idx on public.erreurs_connues_journal (espace_id, erreur_id, ordre);

drop trigger if exists erreurs_connues_journal_ajout_seul on public.erreurs_connues_journal;
create trigger erreurs_connues_journal_ajout_seul before update on public.erreurs_connues_journal for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 3. erreurs_connues_ecarts
create table if not exists public.erreurs_connues_ecarts (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,
  erreur_id uuid not null,
  source_ecart text not null,                                                           -- liste fermée : ecarts_lecture | factures_corrections
  ecart_id uuid not null,                                                               -- l'écart (ecart_id de v_ecarts_lecture) : pas de clé étrangère possible (deux tables), le déclencheur vérifie
  origine text not null,                                                                -- liste fermée : main (une personne) | ia_propose (plus tard)
  retire boolean not null default false                                                 -- vrai = la personne retire ce rattachement ; toujours faux pour ia_propose
);
select public.poser_socle('erreurs_connues_ecarts');
select public.poser_listes_socle('erreurs_connues_ecarts');
select public.poser_par_ou('erreurs_connues_ecarts');
alter table public.erreurs_connues_ecarts drop constraint if exists erreurs_connues_ecarts_erreur_fk;
alter table public.erreurs_connues_ecarts add constraint erreurs_connues_ecarts_erreur_fk foreign key (espace_id, erreur_id) references public.erreurs_connues (espace_id, id);
comment on table public.erreurs_connues_ecarts is 'Le rattachement d''un écart de lecture à une erreur connue, une ligne par geste (ajout seul). Le rattachement COURANT d''un écart est sa dernière ligne d''origine main, si elle n''est pas retirée ; les lignes ia_propose sont ignorées par les vues.';
comment on column public.erreurs_connues_ecarts.ordre is 'Ordre sûr (identité de la base) : le rattachement courant d''un écart est sa dernière ligne d''origine main.';
comment on column public.erreurs_connues_ecarts.erreur_id is 'L''erreur connue à laquelle l''écart est rattaché (même espace).';
comment on column public.erreurs_connues_ecarts.source_ecart is 'D''où vient l''écart : ecarts_lecture ou factures_corrections (liste fermée).';
comment on column public.erreurs_connues_ecarts.ecart_id is 'L''écart (ecart_id de v_ecarts_lecture) : une ligne d''ecarts_lecture OU de factures_corrections selon source_ecart (pas de clé étrangère possible vers deux tables : un déclencheur vérifie qu''elle existe).';
comment on column public.erreurs_connues_ecarts.origine is 'main = une personne a rattaché ; ia_propose = une proposition de l''IA (jamais prise en compte en R-B, ne remplace jamais une ligne main).';
comment on column public.erreurs_connues_ecarts.retire is 'Vrai = la personne retire ce rattachement (origine main seulement) ; toujours faux pour ia_propose.';

select public.poser_contrainte_liste('erreurs_connues_ecarts', 'erreurs_connues_ecarts_source_liste', 'source_ecart = any (array[''ecarts_lecture'', ''factures_corrections''])');
select public.poser_contrainte_liste('erreurs_connues_ecarts', 'erreurs_connues_ecarts_origine_liste', 'origine = any (array[''main'', ''ia_propose''])');
select public.poser_contrainte_liste('erreurs_connues_ecarts', 'erreurs_connues_ecarts_retire_liste', 'origine = ''main'' or not retire');
create index if not exists erreurs_connues_ecarts_cle_idx on public.erreurs_connues_ecarts (espace_id, source_ecart, ecart_id, ordre desc);
create index if not exists erreurs_connues_ecarts_erreur_idx on public.erreurs_connues_ecarts (espace_id, erreur_id, ordre);

drop trigger if exists erreurs_connues_ecarts_ajout_seul on public.erreurs_connues_ecarts;
create trigger erreurs_connues_ecarts_ajout_seul before update on public.erreurs_connues_ecarts for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 4. Les trois vues
-- Le correctif en vigueur d'une erreur : la dernière ligne correctif_note dont l'ordre dépasse celui de la dernière ligne rouverte (sinon aucun).
create or replace view public.v_erreurs_connues_correctifs with (security_invoker = true) as
select j.espace_id, j.erreur_id, j.ordre, j.cycle, j.correctif_type, j.correctif_ref, j.description, j.mis_en_ligne_le, j.cree_par as note_par, j.cree_le as note_le
  from public.erreurs_connues_journal j
 where j.geste = 'correctif_note'
   and j.ordre = (select max(n.ordre) from public.erreurs_connues_journal n where n.espace_id = j.espace_id and n.erreur_id = j.erreur_id and n.geste = 'correctif_note')
   and j.ordre > coalesce((select max(r.ordre) from public.erreurs_connues_journal r where r.espace_id = j.espace_id and r.erreur_id = j.erreur_id and r.geste = 'rouverte'), 0);
comment on view public.v_erreurs_connues_correctifs is 'Le correctif en vigueur de chaque erreur connue (la dernière note de correctif, si elle est postérieure à la dernière réouverture).';

-- Un rattachement courant et son écart. La jointure LATÉRALE pousse le filtre jusqu'à l'écart (sinon chaque lecture recalculerait tout le pont de v_ecarts_lecture).
-- « compte_dans_taux » vient de 091 (une seule fois) ; la date est une comparaison : un retour = un écart qui compte, lu APRÈS le jour de la mise en ligne, ou le jour même mais APRÈS la note du correctif (jours de Paris).
create or replace view public.v_erreurs_connues_cas with (security_invoker = true) as
select s.espace_id, s.erreur_id, s.source_ecart, s.ecart_id, s.rattache_par, s.rattache_le, s.ecart_present, s.objet_id, s.champ, s.lu_le, s.lu_jour, s.cause, s.en_vigueur,
       s.compte_dans_taux, s.raison_non_comptee, s.mis_en_ligne_le,
       coalesce(s.compte_dans_taux and s.mis_en_ligne_le is not null and (s.lu_jour > s.mis_en_ligne_le or (s.lu_jour = s.mis_en_ligne_le and s.lu_le >= s.note_le)), false) as est_retour
  from (
    select r.espace_id, r.erreur_id, r.source_ecart, r.ecart_id, r.cree_par as rattache_par, r.cree_le as rattache_le,
           coalesce(e.presente, false) as ecart_present, e.objet_id, e.champ, e.lu_le, (e.lu_le at time zone 'Europe/Paris')::date as lu_jour,
           e.cause, e.en_vigueur, e.compte_dans_taux, e.raison_non_comptee, c.mis_en_ligne_le, c.note_le
      from public.erreurs_connues_ecarts r
      left join public.v_erreurs_connues_correctifs c on c.espace_id = r.espace_id and c.erreur_id = r.erreur_id
      left join lateral (select true as presente, v.objet_id, v.champ, v.lu_le, v.cause, v.en_vigueur, v.compte_dans_taux, v.raison_non_comptee
                           from public.v_ecarts_lecture v where v.source_ecart = r.source_ecart and v.ecart_id = r.ecart_id) e on true
     where r.origine = 'main' and not r.retire
       and not exists (select 1 from public.erreurs_connues_ecarts later
                        where later.espace_id = r.espace_id and later.source_ecart = r.source_ecart and later.ecart_id = r.ecart_id and later.origine = 'main' and later.ordre > r.ordre)
  ) s;
comment on view public.v_erreurs_connues_cas is 'Les cas d''une erreur connue : une ligne par rattachement COURANT (origine main, non retiré), avec l''écart lu dans v_ecarts_lecture. ecart_present est faux si la correction a disparu de l''historique (la ligne reste). est_retour = l''écart compte dans le taux ET a été lu après le jour de la mise en ligne du correctif en vigueur, ou ce jour-là mais après la note du correctif (jour de Paris).';

-- Une ligne par erreur, avec son statut CALCULÉ à la lecture. Par priorité : classée sans suite (dernier geste parmi classee_sans_suite et rouverte) ; ouverte (pas de correctif en vigueur,
-- ou correctif SANS date : jamais « corrigée » sans date) ; réapparue (au moins un retour) ; sinon corrigée.
create or replace view public.v_erreurs_connues_etat with (security_invoker = true) as
select e.espace_id, e.id as erreur_id, e.numero, e.libelle, e.type_lecture, e.champ, e.entite_id, e.detectee_le, e.cree_par,
       case when d.geste = 'classee_sans_suite' then 'classee_sans_suite'
            when c.erreur_id is null or c.mis_en_ligne_le is null then 'ouverte'
            when coalesce(k.nb_retours, 0) > 0 then 'reapparue'
            else 'corrigee' end as statut,
       1 + coalesce(g.nb_recidives, 0) as cycle_courant,
       coalesce(k.nb_cas, 0) as nb_cas,
       coalesce(k.nb_retours, 0) as nb_cas_apres_correctif,
       coalesce(g.nb_recidives, 0) as nb_recidives,
       g.derniere_reapparition_le,
       k.premiere_lecture_apres_correctif,
       c.ordre as correctif_ordre, c.cycle as correctif_cycle, c.correctif_type, c.correctif_ref, c.description as correctif_description, c.mis_en_ligne_le,
       c.note_par as correctif_note_par, c.note_le as correctif_note_le,
       case when d.geste = 'classee_sans_suite' then d.cree_le end as classee_le
  from public.erreurs_connues e
  left join lateral (select j.geste, j.cree_le from public.erreurs_connues_journal j
                      where j.espace_id = e.espace_id and j.erreur_id = e.id and j.geste in ('classee_sans_suite', 'rouverte') order by j.ordre desc limit 1) d on true
  left join public.v_erreurs_connues_correctifs c on c.espace_id = e.espace_id and c.erreur_id = e.id
  left join lateral (select count(*)::integer as nb_cas, (count(*) filter (where x.est_retour))::integer as nb_retours,
                            min(x.lu_le) filter (where x.est_retour) as premiere_lecture_apres_correctif
                       from public.v_erreurs_connues_cas x where x.espace_id = e.espace_id and x.erreur_id = e.id) k on true
  left join lateral (select (count(*) filter (where j.geste = 'reapparue'))::integer as nb_recidives, max(j.cree_le) filter (where j.geste = 'reapparue') as derniere_reapparition_le
                       from public.erreurs_connues_journal j where j.espace_id = e.espace_id and j.erreur_id = e.id) g on true;
comment on view public.v_erreurs_connues_etat is 'Une ligne par erreur connue. statut = classee_sans_suite, ouverte, reapparue ou corrigee, CALCULÉ à chaque lecture (un écart annulé ou passé en « Autre » fait redevenir l''erreur corrigée ; la trace des gestes reste). Le statut peut être « reapparue » alors que nb_recidives vaut 0 (trace en retard) : le statut fait foi.';

-- ------------------------------------------------------------------ 5. Les cadenas (déclencheurs « ba_ » : lus APRÈS le « par où » posé par le socle ; par_ou_courant() lit app.par_ou)
-- Numérotation : E1, E2… sans trou ni réutilisation (jamais une séquence : elle saute des numéros quand une transaction est annulée). Verrou consultatif par espace.
create or replace function public.erreurs_connues_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_par_ou text := public.par_ou_courant(); v_qui text := public.utilisateur_courant();
begin
  if v_par_ou is null or v_par_ou <> all (array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt']) then
    raise exception 'erreurs_connues : ce chemin n''écrit aucune erreur (écran ou assistant seulement)' using errcode = 'P0001', detail = 'erreur_voie_refusee';
  end if;
  if not public.est_personne_valide(v_qui) then
    raise exception 'erreurs_connues : une erreur est écrite au nom d''une personne' using errcode = 'P0001', detail = 'erreur_personne_obligatoire';
  end if;
  -- Le jour de détection : ni dans le futur (jour de Paris), ni avant 2020 (jamais un « check » qui appellerait now()).
  new.detectee_le := coalesce(new.detectee_le, (now() at time zone 'Europe/Paris')::date);   -- un jour vide (null) vaut aujourd'hui
  if new.detectee_le > (now() at time zone 'Europe/Paris')::date or new.detectee_le < date '2020-01-01' then
    raise exception 'erreurs_connues : le jour de détection est dans le futur ou avant 2020' using errcode = 'P0001', detail = 'erreur_date_invalide';
  end if;
  return new;
end $$;
revoke all on function public.erreurs_connues_garde() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
drop trigger if exists ba_erreurs_connues_garde on public.erreurs_connues;
create trigger ba_erreurs_connues_garde before insert on public.erreurs_connues for each row execute function public.erreurs_connues_garde();

create or replace function public.erreurs_connues_numero() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('erreurs_connues|' || new.espace_id, 0));
  select coalesce(max(e.numero), 0) + 1 into new.numero from public.erreurs_connues e where e.espace_id = new.espace_id;   -- un numéro donné par l'appelant est ÉCRASÉ
  return new;
end $$;
revoke all on function public.erreurs_connues_numero() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
drop trigger if exists bb_erreurs_connues_numero on public.erreurs_connues;
create trigger bb_erreurs_connues_numero before insert on public.erreurs_connues for each row execute function public.erreurs_connues_numero();

-- Le journal : voie, personne, verrou PAR ERREUR (le service de R-B2 prend la MÊME clé : « erreurs_connues|<espace>|<erreur_id en minuscules> »), machine à états, dates.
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
  end if;
  return new;
end $$;
revoke all on function public.erreurs_connues_journal_garde() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
drop trigger if exists ba_erreurs_connues_journal_garde on public.erreurs_connues_journal;
create trigger ba_erreurs_connues_journal_garde before insert on public.erreurs_connues_journal for each row execute function public.erreurs_connues_journal_garde();

-- Le cycle est posé par la base : 1 + le nombre de gestes reapparue de l'erreur, y compris celui-ci (sous le verrou de la garde ci-dessus).
create or replace function public.erreurs_connues_journal_cycle() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  new.cycle := 1 + (select count(*) from public.erreurs_connues_journal j where j.espace_id = new.espace_id and j.erreur_id = new.erreur_id and j.geste = 'reapparue')::integer
                 + case when new.geste = 'reapparue' then 1 else 0 end;
  return new;
end $$;
revoke all on function public.erreurs_connues_journal_cycle() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
drop trigger if exists bb_erreurs_connues_journal_cycle on public.erreurs_connues_journal;
create trigger bb_erreurs_connues_journal_cycle before insert on public.erreurs_connues_journal for each row execute function public.erreurs_connues_journal_cycle();

-- Le rattachement : voie, personne, un seul motif courant par écart, mêmes type et champ, même fournisseur si le motif en vise un, jamais une proposition de l'IA par-dessus une main.
create or replace function public.erreurs_connues_ecarts_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_par_ou text := public.par_ou_courant(); v_qui text := public.utilisateur_courant(); v_er record; v_courant record; v_ec record;
begin
  if v_par_ou is null or v_par_ou <> all (array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt']) then
    raise exception 'erreurs_connues_ecarts : ce chemin n''écrit aucun rattachement (écran ou assistant seulement)' using errcode = 'P0001', detail = 'erreur_voie_refusee';
  end if;
  if not public.est_personne_valide(v_qui) then
    raise exception 'erreurs_connues_ecarts : un rattachement est écrit au nom d''une personne' using errcode = 'P0001', detail = 'erreur_personne_obligatoire';
  end if;
  -- Une valeur hors liste, ou un champ obligatoire vide : la contrainte de la table la refusera, sans passer par les recherches ci-dessous.
  if new.source_ecart is null or new.source_ecart <> all (array['ecarts_lecture', 'factures_corrections']) or new.origine is null or new.origine <> all (array['main', 'ia_propose'])
     or new.ecart_id is null or new.erreur_id is null or (new.origine = 'ia_propose' and new.retire) then
    return new;
  end if;
  select e.* into v_er from public.erreurs_connues e where e.espace_id = new.espace_id and e.id = new.erreur_id;
  if not found then return new; end if;   -- erreur inconnue : la clé étrangère refusera
  -- Un seul geste à la fois sur un même écart.
  perform pg_advisory_xact_lock(hashtextextended('erreurs_connues_ecart|' || new.espace_id || '|' || new.source_ecart || '|' || new.ecart_id::text, 0));
  select r.* into v_courant from public.erreurs_connues_ecarts r
   where r.espace_id = new.espace_id and r.source_ecart = new.source_ecart and r.ecart_id = new.ecart_id and r.origine = 'main' order by r.ordre desc limit 1;

  if new.origine = 'ia_propose' then
    if found then
      raise exception 'erreurs_connues_ecarts : une proposition de l''IA ne remplace jamais le choix d''une personne' using errcode = 'P0001', detail = 'rattachement_ia_refuse';
    end if;
  elsif new.retire then
    if not found or v_courant.retire or v_courant.erreur_id <> new.erreur_id then
      raise exception 'erreurs_connues_ecarts : cet écart n''est pas rattaché à cette erreur' using errcode = 'P0001', detail = 'rattachement_rien_a_retirer';
    end if;
    return new;   -- retirer marche même si la correction a disparu de l'historique
  elsif found and not v_courant.retire and v_courant.erreur_id = new.erreur_id then
    raise exception 'erreurs_connues_ecarts : cet écart est déjà rattaché à cette erreur' using errcode = 'P0001', detail = 'rattachement_deja';
  end if;

  select v.type_lecture, v.champ, v.entite_id into v_ec from public.v_ecarts_lecture v where v.source_ecart = new.source_ecart and v.ecart_id = new.ecart_id;
  if not found then
    raise exception 'erreurs_connues_ecarts : cet écart n''existe pas' using errcode = 'P0001', detail = 'rattachement_ecart_introuvable';
  end if;
  if v_ec.champ is null or v_ec.type_lecture <> v_er.type_lecture or v_ec.champ <> v_er.champ then
    raise exception 'erreurs_connues_ecarts : le type de lecture ou le champ de l''écart n''est pas celui de l''erreur' using errcode = 'P0001', detail = 'rattachement_type_champ_different';
  end if;
  if v_er.entite_id is not null and v_ec.entite_id is distinct from v_er.entite_id then
    raise exception 'erreurs_connues_ecarts : l''erreur vise un autre fournisseur que celui de l''écart' using errcode = 'P0001', detail = 'rattachement_entite_differente';
  end if;
  return new;
end $$;
revoke all on function public.erreurs_connues_ecarts_garde() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
drop trigger if exists ba_erreurs_connues_ecarts_garde on public.erreurs_connues_ecarts;
create trigger ba_erreurs_connues_ecarts_garde before insert on public.erreurs_connues_ecarts for each row execute function public.erreurs_connues_ecarts_garde();

-- ------------------------------------------------------------------ 6. La trace de la réapparition (AUCUN déclencheur sur une table de 091)
-- Écrit UN SEUL geste « reapparue » par cycle quand le statut calculé est « réapparue » ; idempotente (trois écarts du même cycle = un geste, les trois comptés). Rend vrai si elle a écrit.
-- Le geste est écrit au nom de la personne qui a déclenché le constat, par sa voie ; la garde du journal le contrôle comme un geste fait à la main.
create or replace function public.erreurs_constater_reapparition(p_erreur uuid) returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.espace_obligatoire(); v_et record;
begin
  perform pg_advisory_xact_lock(hashtextextended('erreurs_connues|' || v_espace || '|' || p_erreur::text, 0));
  select s.* into v_et from public.v_erreurs_connues_etat s where s.espace_id = v_espace and s.erreur_id = p_erreur;
  if not found or v_et.statut <> 'reapparue' then return false; end if;
  if exists (select 1 from public.erreurs_connues_journal j where j.espace_id = v_espace and j.erreur_id = p_erreur and j.geste = 'reapparue' and j.ordre > v_et.correctif_ordre) then
    return false;
  end if;
  insert into public.erreurs_connues_journal (erreur_id, geste) values (p_erreur, 'reapparue');
  return true;
end $$;
revoke all on function public.erreurs_constater_reapparition(uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;

create or replace function public.erreurs_connues_constat_apres_ecart() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform public.erreurs_constater_reapparition(new.erreur_id);
  return null;
end $$;
revoke all on function public.erreurs_connues_constat_apres_ecart() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
drop trigger if exists ca_erreurs_connues_ecarts_constat on public.erreurs_connues_ecarts;
create trigger ca_erreurs_connues_ecarts_constat after insert on public.erreurs_connues_ecarts for each row
  when (new.origine = 'main' and not new.retire) execute function public.erreurs_connues_constat_apres_ecart();

create or replace function public.erreurs_connues_constat_apres_journal() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform public.erreurs_constater_reapparition(new.erreur_id);
  return null;
end $$;
revoke all on function public.erreurs_connues_constat_apres_journal() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
drop trigger if exists ca_erreurs_connues_journal_constat on public.erreurs_connues_journal;
create trigger ca_erreurs_connues_journal_constat after insert on public.erreurs_connues_journal for each row
  when (new.geste = 'correctif_note') execute function public.erreurs_connues_constat_apres_journal();

-- ------------------------------------------------------------------ 7. Les droits, rôle par rôle (007 redonne tout à n8n et aux indicateurs : ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.erreurs_connues, public.erreurs_connues_journal, public.erreurs_connues_ecarts from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.erreurs_connues, public.erreurs_connues_journal, public.erreurs_connues_ecarts to porte;
revoke all on public.v_erreurs_connues_correctifs, public.v_erreurs_connues_cas, public.v_erreurs_connues_etat from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_erreurs_connues_correctifs, public.v_erreurs_connues_cas, public.v_erreurs_connues_etat to porte;
-- Les fonctions : toutes retirées à tout le monde (007 rend « execute » à porte, n8n et indicateurs), puis la SEULE fonction de constat est rendue à porte.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'erreurs\_connues\_%' or p.proname = 'erreurs_constater_reapparition') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f.sig);
  end loop;
end $$;
grant execute on function public.erreurs_constater_reapparition(uuid) to porte;

-- ------------------------------------------------------------------ 8. Le registre
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('erreurs_connues', 'source', null, null, false,
   'Le registre des erreurs connues de la lecture de l''IA : un motif (E1, E2…) = un type de lecture + un champ (+ un fournisseur facultatif). Ajout seul ; numéro posé par la base.',
   'Ajout seul : aucune ligne ne se modifie ; deux erreurs peuvent viser le même champ (par exemple pour deux fournisseurs différents).'),
  ('erreurs_connues_journal', 'source', null, null, false,
   'Les gestes sur une erreur connue : correctif noté, réapparue, rouverte, classée sans suite. Une ligne par geste, gardée pour toujours ; les cycles d''une erreur sont ses lignes.',
   'Ajout seul : plusieurs lignes par erreur sont normales ; la plus récente fait foi.'),
  ('erreurs_connues_ecarts', 'source', null, null, false,
   'Le rattachement d''un écart de lecture à une erreur connue, fait à la main. Une ligne par geste ; la dernière ligne d''origine main fait foi.',
   'Ajout seul : plusieurs lignes par écart sont normales (re-rattacher, retirer) ; la plus récente fait foi.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

-- Comme 091 : PAS de poser_listes_fermees() ; chaque table a reçu ses listes du socle et son « par où » plus haut ; ici : la liste des tables du journal (verrou pris plus haut) et l'identifiant figé.
select public.poser_liste_tables_journal();
select public.poser_id_fige('erreurs_connues');
select public.poser_id_fige('erreurs_connues_journal');
select public.poser_id_fige('erreurs_connues_ecarts');

select public.remplir_mode_emploi();
-- Rien de ces tables ne se saisit dans un tableau de données : le registre des erreurs connues a son propre écran (plus tard) et ses outils.
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Les erreurs connues de la lecture de l''IA s''enregistrent depuis leur propre écran, pas dans un tableau de données.'
 where objet in ('erreurs_connues', 'erreurs_connues_journal', 'erreurs_connues_ecarts');
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
