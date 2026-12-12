-- 086 : Prévisionnel, PR 11 : l'ORIGINE de la lecture d'une balance PDF (« valeur lue par l'IA : l'origine reste en base »). PAS ENCORE INSTALLÉE. Installation : avec l'accord de Jérôme,
-- base d'essai d'abord, une sauvegarde avant et une répétition à blanc ; l'espace concerné prévenu. Prérequis : 081 (module Prévisionnel). Aucune ligne existante n'est touchée.
-- Numéro 086 : 082 à 085 sont ceux de la Trésorerie ; à renuméroter si une autre PR prend 086 avant la fusion.
--
-- Ce que fait ce fichier : trois colonnes (facultatives) sur previsionnel_documents.
--   comptes_lus_par_ia : les numéros de comptes (classes 6 et 7) d'une balance PDF que le CODE n'a pas su lire et qu'une IA a lus (repli) ; vide ou absent = tout a été lu par le code.
--   modele_lecture     : le modèle d'IA qui les a lus.
--   comptes_non_lus    : les comptes (classes 6 et 7) que NI le code NI l'IA n'ont su lire dans la balance PDF : une ligne qui en porte un n'est JAMAIS remplie par la lecture (son cumul serait faux),
--                        sa case dit « compte non lu : saisis le montant ». Posée au dépôt, avec les deux autres.
-- Elles se posent UNE fois, au dépôt du document (la porte a déjà le droit de modifier un document, test 81 règle 4.3) ; la valeur lue d'une ligne (previsionnel_valeurs_lues.lecteur / .modele)
-- les reprend : « ia » si un des comptes additionnés vient de ce repli. Une correction à la main s'ajoute à côté, la valeur lue n'est jamais écrasée (migration 081, inchangée).
-- Rien n'est écrit du contenu du PDF : ni libellé de compte, ni texte, ni nom.
-- Rejouable (add column if not exists). Prouvée par le test 86_previsionnel_balance_pdf.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.previsionnel_documents') is null then
    raise exception '086 demande la migration 081 (module Prévisionnel)';
  end if;
end $$;

alter table public.previsionnel_documents add column if not exists comptes_lus_par_ia text[];
alter table public.previsionnel_documents add column if not exists modele_lecture text;
alter table public.previsionnel_documents add column if not exists comptes_non_lus text[];
alter table public.previsionnel_documents drop constraint if exists previsionnel_documents_comptes_ia;
alter table public.previsionnel_documents add constraint previsionnel_documents_comptes_ia
  check (comptes_lus_par_ia is null or (cardinality(comptes_lus_par_ia) between 1 and 5000 and array_to_string(comptes_lus_par_ia, ',') ~ '^[67][0-9]{2,11}(,[67][0-9]{2,11})*$'));
alter table public.previsionnel_documents drop constraint if exists previsionnel_documents_comptes_non_lus;
alter table public.previsionnel_documents add constraint previsionnel_documents_comptes_non_lus
  check (comptes_non_lus is null or (cardinality(comptes_non_lus) between 1 and 5000 and array_to_string(comptes_non_lus, ',') ~ '^[67][0-9]{2,11}(,[67][0-9]{2,11})*$'));
alter table public.previsionnel_documents drop constraint if exists previsionnel_documents_modele_lecture;
alter table public.previsionnel_documents add constraint previsionnel_documents_modele_lecture
  check (modele_lecture is null or (char_length(modele_lecture) between 1 and 100 and modele_lecture !~ '[\x01-\x1f\x7f]'));

-- Le mode d'emploi : une ligne par colonne (règles générales de 013), puis chaque espace reçoit sa copie (050).
-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
select public.remplir_mode_emploi();
select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
select public.preparer_espaces();
