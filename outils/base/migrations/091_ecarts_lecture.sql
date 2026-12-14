-- 091 : la MESURE de « où l'IA se trompe » (boucle de rétroaction de la lecture IA, PR R-A ; aucun écran, aucun registre d'erreurs connues, aucun appel à une IA).
-- PLAN : pas encore installée. Installation SEULE, par son fichier, après fusion, avec l'accord de Jérôme (sauvegarde avant, répétition à blanc, une transaction, chaque espace).
-- Elle ne dépend QUE de 036 (factures de test), 074 et 075 (corrections de factures) et des rôles robot_courrier (054) et robot_lecture (058). Elle NE dépend PAS de 088 (réglages de l'IA) :
-- un rejeu complet des migrations poserait 088 aussi ; ne pas l'utiliser tant que 088 n'a pas l'accord de Jérôme. Aucune ligne existante n'est lue ni réécrite ; aucune table, colonne, vue
-- ou fonction existante n'est modifiée ; aucune fonction « security definer » ; acteurs_sans_personne() et est_par_ou_valide() ne sont PAS touchées (aucun acteur nouveau).
--
-- Ce que fait ce fichier :
--   1. Deux tables neuves, en AJOUT SEUL :
--        - ecarts_lecture : un écart (« l'IA a lu A, la personne a mis B ») déclaré par un module qui n'a pas déjà son historique. La valeur lue est gardée BRUTE (telle quelle, jamais
--          rognée ni normalisée), avec la date de la lecture ;
--        - ecarts_causes : le « pourquoi » d'un écart, une ligne par changement (la cause COURANTE d'un écart est sa ligne d'`ordre` le plus grand ; l'ancienne reste) :
--          « ia_trompee » (L'IA s'est trompée, par défaut) ou « autre » (+ précision facultative). Seul le premier compte dans le taux.
--   2. Une vue, v_ecarts_lecture, qui réunit ecarts_lecture et l'historique de corrections de factures DÉJÀ gardé (factures_corrections, lu par un PONT sur v_corrections_facture :
--      jamais copié, jamais modifié, jamais écrit), avec pour chaque écart : valeur lue, valeur humaine, date et numéro de la lecture, cause courante, et « compte_dans_taux » (sinon la raison).
--      Un « scan de lecture » est UN SEUL concept : un scan avec extraction ET sans erreur d'extraction ET dont la source n'est pas « courriel:courrier » (le scan d'arrivée n'est PAS une lecture).
--   3. Les cadenas : seules les voies `ecran` et `assistant*` écrivent (n8n, robots, migration, base : jamais), toujours par une PERSONNE ; pas de modification ni de suppression ; listes fermées.
--   4. Les droits : `porte` lit et AJOUTE sur les deux tables (jamais de modification ni de suppression) et lit la vue ; n8n (robot_reflets), indicateurs, robot_courrier et robot_lecture :
--      AUCUN droit sur ces tables NI sur la vue.
--   Le journal automatique du socle (zz_socle_journal) recopie les valeurs dans journal_modifications, lisible par robot_reflets et indicateurs (007) : « aucun droit pour n8n » ne vaut que pour
--   les tables et la vue. Décision prise seul : on garde ce journal (comme factures_corrections) ; un futur type sensible (courrier) devra trancher avant de se brancher.
-- Pour qu'un nouveau module se branche : une migration qui étend les trois listes fermées d'ecarts_lecture (type, objet, champ). Le seul type de la base est « facture_achat ».
-- Table neuve : TOUS les gestes (poser_socle, registre, listes du socle, liste des tables du journal sous verrou, par où, identifiant figé, déclencheur ajout_seul, droits, mode d'emploi).
-- Rejouable. Retour arrière : scripts/091-revenir.sql (aucune ligne n'est effacée). Mesure du volume : scripts/091-volume.sql.
-- ATTENTION APRÈS UN REJEU DE 007 : elle redonne des droits aux rôles de n8n et des indicateurs sur toutes les TABLES, VUES et FONCTIONS ; rejouer 091 ensuite (ses « revoke » les retirent), puis vérifier.
-- Aucun index n'est posé sur une table existante (un index sur lignes_facture_lues(cree_le) accélérerait le dénominateur du taux : à annoncer à Jérôme avant, le volume mesuré le dira).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_corrections_facture') is null or to_regprocedure('public.scan_affiche_facture(uuid)') is null or to_regclass('public.v_factures_test') is null
     or to_regclass('public.lignes_facture_corrigees') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '091 demande les migrations 036, 074 et 075 et les rôles robot_courrier (054) et robot_lecture (058)';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. ecarts_lecture
create table if not exists public.ecarts_lecture (
  id uuid primary key default gen_random_uuid(),
  rang bigint generated always as identity,                                             -- ordre SÛR : le dernier écart d'une clé est la ligne de rang le plus grand
  type_lecture text not null,                                                           -- liste fermée plus bas : facture_achat
  objet_type text not null,                                                             -- liste fermée plus bas : facture
  objet_id text not null,                                                               -- ce que l'IA a lu (texte borné, JAMAIS une clé étrangère : le service vérifie)
  sous_objet_id text,                                                                   -- facultatif : par exemple la ligne d'une facture
  champ text not null,                                                                  -- liste fermée par type
  valeur_lue_brute text,                                                                -- ce que l'IA a rendu, TELLE QUELLE (jamais rognée, normalisée ni reconstituée) ; vide autorisé
  valeur_humaine text,                                                                  -- ce que la personne a mis ; vide autorisé
  entite_id text,                                                                       -- facultatif : le fournisseur ou l'expéditeur
  lu_le timestamptz not null,                                                           -- quand l'IA a lu
  corrige_le timestamptz not null default now(),                                        -- quand la personne a corrigé
  version_lecture text                                                                  -- facultatif : étiquette libre (modèle, règle)
);
select public.poser_socle('ecarts_lecture');
-- Le « par où » et les listes du socle d'abord (la vue lit la colonne par_ou) : poser_par_ou ajoute la colonne.
select public.poser_listes_socle('ecarts_lecture');
select public.poser_par_ou('ecarts_lecture');
comment on table public.ecarts_lecture is 'Un écart de lecture de l''IA : ce que l''IA a lu (valeur brute, date de lecture) et ce que la personne a mis à la place, déclaré par un module qui n''a pas déjà son historique. Ajout seul. Les corrections de factures ne sont PAS copiées ici : la vue v_ecarts_lecture les lit dans leur historique.';
comment on column public.ecarts_lecture.rang is 'Ordre sûr (identité de la base) : le dernier écart d''une clé (type, objet, sous-objet, champ) est la ligne de rang le plus grand.';
comment on column public.ecarts_lecture.type_lecture is 'Le genre de lecture, d''une liste fermée (facture_achat).';
comment on column public.ecarts_lecture.objet_type is 'Le genre d''objet lu, d''une liste fermée par type (facture).';
comment on column public.ecarts_lecture.objet_id is 'L''identifiant de l''objet lu (texte de 1 à 80 caractères, jamais une clé étrangère).';
comment on column public.ecarts_lecture.sous_objet_id is 'Facultatif : l''identifiant d''une partie de l''objet (par exemple la ligne d''une facture), 1 à 80 caractères.';
comment on column public.ecarts_lecture.champ is 'Le champ corrigé, d''une liste fermée par type.';
comment on column public.ecarts_lecture.valeur_lue_brute is 'Ce que l''IA a rendu, copié tel quel (jamais rogné ni normalisé), 4 000 caractères au plus ; vide autorisé.';
comment on column public.ecarts_lecture.valeur_humaine is 'Ce que la personne a mis à la place, 4 000 caractères au plus ; vide autorisé.';
comment on column public.ecarts_lecture.entite_id is 'Facultatif : le fournisseur ou l''expéditeur concerné (texte de 1 à 80 caractères).';
comment on column public.ecarts_lecture.lu_le is 'Quand l''IA a lu (ni dans le futur de plus de 5 minutes, ni avant le 01/01/2020).';
comment on column public.ecarts_lecture.corrige_le is 'Quand la personne a corrigé (jamais avant lu_le) ; posé par la base à l''écriture.';
comment on column public.ecarts_lecture.version_lecture is 'Facultatif : étiquette libre de la lecture (modèle, règle), 1 à 120 caractères.';

select public.poser_contrainte_liste('ecarts_lecture', 'ecarts_lecture_type_liste', 'type_lecture = any (array[''facture_achat''])');
select public.poser_contrainte_liste('ecarts_lecture', 'ecarts_lecture_objet_type_liste', '(type_lecture = ''facture_achat'' and objet_type = any (array[''facture'']))');
select public.poser_contrainte_liste('ecarts_lecture', 'ecarts_lecture_champ_liste',
  '(type_lecture = ''facture_achat'' and champ = any (array[''fournisseur'', ''numero'', ''date_facture'', ''montant_ht'', ''montant_tva'', ''montant_ttc'', ''type_document'', ''siren'', '
  || '''ligne_reference'', ''ligne_designation'', ''ligne_quantite'', ''ligne_unite'', ''ligne_prix_unitaire_ht'', ''ligne_remise_pct'', ''ligne_montant_ht'', ''ligne_taux_tva'']))');

create index if not exists ecarts_lecture_periode_idx on public.ecarts_lecture (espace_id, type_lecture, lu_le);
create index if not exists ecarts_lecture_cle_idx on public.ecarts_lecture (espace_id, type_lecture, objet_type, objet_id, coalesce(sous_objet_id, ''), champ, rang);

drop trigger if exists ecarts_lecture_ajout_seul on public.ecarts_lecture;
create trigger ecarts_lecture_ajout_seul before update on public.ecarts_lecture for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 2. ecarts_causes
create table if not exists public.ecarts_causes (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                                            -- ordre SÛR : la cause courante d'un écart est la ligne d'ordre le plus grand
  source_ecart text not null,                                                           -- liste fermée : ecarts_lecture | factures_corrections
  ecart_id uuid not null,                                                               -- une ligne d'ecarts_lecture OU de factures_corrections (pas de clé étrangère possible : le déclencheur vérifie)
  cause text not null,                                                                  -- liste fermée : ia_trompee | autre
  precision_cause text                                                                  -- facultatif, texte seulement avec « autre » (1 à 200 caractères)
);
select public.poser_socle('ecarts_causes');
-- Le « par où » et les listes du socle d'abord (la vue lit la colonne par_ou) : poser_par_ou ajoute la colonne.
select public.poser_listes_socle('ecarts_causes');
select public.poser_par_ou('ecarts_causes');
comment on table public.ecarts_causes is 'Le « pourquoi » d''un écart de lecture : une ligne par changement (ajout seul). La cause courante d''un écart est sa ligne d''ordre le plus grand ; sans ligne : « L''IA s''est trompée », sauf les corrections de motif « information du fournisseur » ou « autre », classées « Autre » d''office.';
comment on column public.ecarts_causes.ordre is 'Ordre sûr (identité de la base) : la cause courante d''un écart est la ligne d''ordre le plus grand.';
comment on column public.ecarts_causes.source_ecart is 'D''où vient l''écart : ecarts_lecture ou factures_corrections (liste fermée).';
comment on column public.ecarts_causes.ecart_id is 'L''écart : une ligne d''ecarts_lecture ou de factures_corrections selon source_ecart (pas de clé étrangère possible vers deux tables : un déclencheur vérifie qu''elle existe).';
comment on column public.ecarts_causes.cause is 'ia_trompee = « L''IA s''est trompée » (compte dans le taux) ; autre = « Autre » (ne compte pas).';
comment on column public.ecarts_causes.precision_cause is 'Facultatif : la précision de la personne, seulement avec la cause « autre » (1 à 200 caractères).';

select public.poser_contrainte_liste('ecarts_causes', 'ecarts_causes_source_liste', 'source_ecart = any (array[''ecarts_lecture'', ''factures_corrections''])');
select public.poser_contrainte_liste('ecarts_causes', 'ecarts_causes_cause_liste', 'cause = any (array[''ia_trompee'', ''autre''])');
alter table public.ecarts_causes drop constraint if exists ecarts_causes_precision_liste;
alter table public.ecarts_causes add constraint ecarts_causes_precision_liste check (
  precision_cause is null or (cause = 'autre' and char_length(precision_cause) between 1 and 200 and precision_cause = btrim(precision_cause) and precision_cause !~ '[[:cntrl:]]'));

create index if not exists ecarts_causes_ecart_idx on public.ecarts_causes (espace_id, source_ecart, ecart_id, ordre desc);

drop trigger if exists ecarts_causes_ajout_seul on public.ecarts_causes;
create trigger ecarts_causes_ajout_seul before update on public.ecarts_causes for each row execute function public.ajout_seul();

-- ------------------------------------------------------------------ 3. Les cadenas (déclencheurs « ba_ » : lus APRÈS le « par où » posé par le socle ; par_ou_courant() lit app.par_ou)
create or replace function public.ecarts_lecture_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_par_ou text := public.par_ou_courant(); v_qui text := public.utilisateur_courant();
begin
  if v_par_ou is null or v_par_ou <> all (array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt']) then
    raise exception 'ecarts_lecture : ce chemin n''écrit aucun écart (écran ou assistant seulement)' using errcode = 'P0001', detail = 'ecart_voie_refusee';
  end if;
  if not public.est_personne_valide(v_qui) then
    raise exception 'ecarts_lecture : un écart est écrit au nom d''une personne' using errcode = 'P0001', detail = 'ecart_personne_obligatoire';
  end if;
  if new.objet_id is null or char_length(new.objet_id) not between 1 and 80 or new.objet_id <> btrim(new.objet_id) or new.objet_id ~ '[[:cntrl:]]'
     or (new.sous_objet_id is not null and (char_length(new.sous_objet_id) not between 1 and 80 or new.sous_objet_id <> btrim(new.sous_objet_id) or new.sous_objet_id ~ '[[:cntrl:]]'))
     or (new.entite_id is not null and (char_length(new.entite_id) not between 1 and 80 or new.entite_id <> btrim(new.entite_id) or new.entite_id ~ '[[:cntrl:]]'))
     or (new.version_lecture is not null and (char_length(new.version_lecture) not between 1 and 120 or new.version_lecture <> btrim(new.version_lecture) or new.version_lecture ~ '[[:cntrl:]]')) then
    raise exception 'ecarts_lecture : un identifiant ou une étiquette est vide, trop long ou contient un caractère de contrôle' using errcode = 'P0001', detail = 'ecart_texte_invalide';
  end if;
  if char_length(new.valeur_lue_brute) > 4000 or char_length(new.valeur_humaine) > 4000 then
    raise exception 'ecarts_lecture : une valeur dépasse 4 000 caractères' using errcode = 'P0001', detail = 'ecart_valeur_trop_longue';
  end if;
  -- Tolérance de 5 minutes sur la lecture ET la correction (horloges de deux machines) ; en pratique la date de correction (par défaut now()) doit être >= la lecture, donc une lecture dans le futur est refusée par le contrôle suivant.
  if new.lu_le > now() + interval '5 minutes' or new.lu_le < timestamptz '2020-01-01 00:00:00+00' then
    raise exception 'ecarts_lecture : la date de lecture est dans le futur ou avant 2020' using errcode = 'P0001', detail = 'ecart_lu_le_invalide';
  end if;
  if new.corrige_le < new.lu_le or new.corrige_le > now() + interval '5 minutes' then
    raise exception 'ecarts_lecture : la date de correction est avant la lecture ou dans le futur' using errcode = 'P0001', detail = 'ecart_dates_incoherentes';
  end if;
  return new;
end $$;
revoke all on function public.ecarts_lecture_garde() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
drop trigger if exists ba_ecarts_lecture_garde on public.ecarts_lecture;
create trigger ba_ecarts_lecture_garde before insert on public.ecarts_lecture for each row execute function public.ecarts_lecture_garde();

create or replace function public.ecarts_causes_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_par_ou text := public.par_ou_courant(); v_qui text := public.utilisateur_courant(); v_ok boolean;
begin
  if v_par_ou is null or v_par_ou <> all (array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt']) then
    raise exception 'ecarts_causes : ce chemin n''écrit aucune cause (écran ou assistant seulement)' using errcode = 'P0001', detail = 'ecart_voie_refusee';
  end if;
  if not public.est_personne_valide(v_qui) then
    raise exception 'ecarts_causes : une cause est écrite au nom d''une personne' using errcode = 'P0001', detail = 'ecart_personne_obligatoire';
  end if;
  if new.precision_cause is not null and not (new.cause = 'autre' and char_length(new.precision_cause) between 1 and 200 and new.precision_cause = btrim(new.precision_cause) and new.precision_cause !~ '[[:cntrl:]]') then
    raise exception 'ecarts_causes : la précision est refusée (seulement avec « autre », 1 à 200 caractères, sans caractère de contrôle)' using errcode = 'P0001', detail = 'ecart_precision_refusee';
  end if;
  -- L'écart existe, dans le MÊME espace (la sécurité par ligne le garantit). Pour une correction de facture : jamais un « retour à la valeur lue » (c'est l'annulation, pas un écart).
  if new.source_ecart = 'ecarts_lecture' then
    select exists (select 1 from public.ecarts_lecture e where e.id = new.ecart_id and e.espace_id = new.espace_id) into v_ok;
  else
    select exists (select 1 from public.factures_corrections c where c.id = new.ecart_id and c.espace_id = new.espace_id and c.genre in ('correction', 'ajout_ligne')) into v_ok;
  end if;
  if not v_ok then
    raise exception 'ecarts_causes : cet écart n''existe pas (ou n''est pas une correction)' using errcode = 'P0001', detail = 'ecart_introuvable';
  end if;
  return new;
end $$;
revoke all on function public.ecarts_causes_garde() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
drop trigger if exists ba_ecarts_causes_garde on public.ecarts_causes;
create trigger ba_ecarts_causes_garde before insert on public.ecarts_causes for each row execute function public.ecarts_causes_garde();

-- ------------------------------------------------------------------ 4. La vue v_ecarts_lecture
-- Deux sources aux MÊMES colonnes, réunies par UNION ALL (conversions explicites), puis les colonnes calculées « compte_dans_taux » et « raison_non_comptee » (UNE seule raison, par priorité).
-- Source (a) ecarts_lecture. Source (b) le PONT sur v_corrections_facture (074) : factures_corrections n'est ni copiée, ni modifiée, ni écrite ; les lignes de genre « retour_lue » n'y sont PAS.
--   Date et numéro de lecture d'un écart du pont (PAS scan_affiche_facture, qui rend le scan affiché AUJOURD'HUI) : le scan DE LA CORRECTION : champ de ligne : le scan de la ligne corrigée
--   (lignes archivées comprises) ; champ d'en-tête : le dernier scan de lecture de la facture reçu avant la correction. Scan de lecture = extraction non nulle, sans erreur d'extraction,
--   source <> 'courriel:courrier'. numero_lecture = rang de ce scan parmi les scans de lecture de la facture (1 = première vraie lecture).
--   Le fournisseur (entite_id) suit la règle de 074 : celui de la fiche, sinon celui du SIREN ; les totaux de lectures du service (dénominateurs) suivent la MÊME expression.
--   Valeur lue du pont = la valeur RANGÉE par la lecture (colonnes typées du scan : 100.00, AAAA-MM-JJ), pas le texte d'origine de l'IA (qui reste dans factures_scans.extraction, non exposé).
--   Une correction d'avant M16 n'a pas de valeur lue gardée (valeur_lue_connue = faux) ; une lecture réellement vide d'après M16 est une vraie lecture vide (connue).
create or replace view public.v_ecarts_lecture with (security_invoker = true) as
select u.*,
       (u.en_vigueur and u.valeur_lue_connue and u.cause = 'ia_trompee' and u.genre = 'correction' and not u.facture_de_test and u.lu_le is not null) as compte_dans_taux,
       case when u.facture_de_test then 'facture_de_test'
            when not u.en_vigueur then 'non_en_vigueur'
            when not u.valeur_lue_connue then 'valeur_lue_inconnue'
            when u.genre = 'ajout_ligne' then 'ligne_ajoutee'
            when u.cause <> 'ia_trompee' then 'cause_autre'
            when u.lu_le is null then 'date_de_lecture_inconnue'
       end as raison_non_comptee
from (
  select e.id as ecart_id, 'ecarts_lecture'::text as source_ecart, e.type_lecture, e.objet_type, e.objet_id, e.sous_objet_id, e.champ,
         e.valeur_lue_brute, true as valeur_lue_connue, e.valeur_humaine, e.entite_id, null::text as entite_libelle, e.lu_le,
         null::integer as numero_lecture, null::text as mode_lecture, e.version_lecture, e.cree_par as corrige_par, e.corrige_le, e.par_ou,
         'correction'::text as genre, null::text as motif_type,
         (not exists (select 1 from public.ecarts_lecture p
                       where p.espace_id = e.espace_id and p.type_lecture = e.type_lecture and p.objet_type = e.objet_type and p.objet_id = e.objet_id
                         and coalesce(p.sous_objet_id, '') = coalesce(e.sous_objet_id, '') and p.champ = e.champ and p.rang > e.rang)
          and e.valeur_humaine is distinct from e.valeur_lue_brute) as en_vigueur,
         coalesce(k.cause, 'ia_trompee') as cause, k.precision_cause, false as cause_automatique,
         false as facture_de_test
    from public.ecarts_lecture e
    left join lateral (select c.cause, c.precision_cause from public.ecarts_causes c
                        where c.espace_id = e.espace_id and c.source_ecart = 'ecarts_lecture' and c.ecart_id = e.id order by c.ordre desc limit 1) k on true
  union all
  select p.correction_id, 'factures_corrections'::text, 'facture_achat'::text, 'facture'::text, p.facture_id::text, p.ligne_id::text, p.champ,
         p.valeur_lue, p.regle_m16, p.valeur, coalesce(i.fournisseur_id, (select f.id from public.fournisseurs f where f.siren = i.fournisseur_siren limit 1))::text, p.entite_libelle, sc.cree_le,
         sc.numero, sc.extraction ->> 'lecture',
         nullif(concat_ws(' · ', sc.source_nom, 'règle ' || (sc.extraction ->> 'regle_fournisseur')), ''), p.qui, p.quand, p.par_ou,
         p.genre, p.motif_type,
         (p.en_vigueur and not (p.regle_m16 and p.genre = 'correction' and p.valeur is not distinct from p.valeur_lue)),
         coalesce(k.cause, case when p.motif_type in ('information_du_fournisseur', 'autre') then 'autre' else 'ia_trompee' end), k.precision_cause,
         (k.cause is null and p.motif_type in ('information_du_fournisseur', 'autre')),
         exists (select 1 from public.v_factures_test t where t.facture_id = p.facture_id)
    from (select c.correction_id, c.facture_id, c.ligne_id, c.champ, c.valeur_lue, c.valeur, c.genre, c.en_vigueur, c.qui, c.quand, c.par_ou, c.fournisseur as entite_libelle,
                 c.motif_type, c.regle_m16
            from public.v_corrections_facture c where c.genre in ('correction', 'ajout_ligne')) p
    join public.factures_identite i on i.id = p.facture_id
    left join public.lignes_facture_lues l on l.id = p.ligne_id
    left join lateral (select s.id, s.cree_le, s.source_nom, s.extraction,
                              (select count(*) from public.factures_scans s2
                                where s2.facture_id = s.facture_id and s2.extraction is not null and s2.extraction_erreur is null
                                  and coalesce(s2.source_nom, '') <> 'courriel:courrier' and s2.rang <= s.rang)::integer as numero
                         from public.factures_scans s
                        where s.facture_id = p.facture_id and s.extraction is not null and s.extraction_erreur is null and coalesce(s.source_nom, '') <> 'courriel:courrier'
                          and ((p.ligne_id is null and s.cree_le <= p.quand) or (p.ligne_id is not null and s.id = l.scan_id))
                        order by s.rang desc limit 1) sc on true
    left join lateral (select c2.cause, c2.precision_cause from public.ecarts_causes c2
                        where c2.espace_id = i.espace_id and c2.source_ecart = 'factures_corrections' and c2.ecart_id = p.correction_id order by c2.ordre desc limit 1) k on true
) u;
comment on view public.v_ecarts_lecture is 'Les écarts de lecture de l''IA, une ligne par écart : ecarts_lecture plus le pont sur l''historique de corrections de factures. compte_dans_taux dit si l''écart entre dans le taux d''erreur ; sinon raison_non_comptee dit pourquoi (un écart non compté reste listé).';

-- ------------------------------------------------------------------ 5. Les droits, rôle par rôle (007 redonne tout à n8n et aux indicateurs : ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.ecarts_lecture, public.ecarts_causes from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.ecarts_lecture, public.ecarts_causes to porte;
revoke all on public.v_ecarts_lecture from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_ecarts_lecture to porte;

-- ------------------------------------------------------------------ 6. Le registre
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('ecarts_lecture', 'source', null, null, false,
   'Un écart de lecture de l''IA : ce que l''IA a lu (valeur brute et date de lecture) et ce que la personne a mis à la place, déclaré par un module qui n''a pas déjà son historique. Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie ; plusieurs lignes par champ d''un même objet sont normales : la plus récente fait foi.'),
  ('ecarts_causes', 'source', null, null, false,
   'Le « pourquoi » d''un écart de lecture : « L''IA s''est trompée » ou « Autre » (avec une précision facultative). Une ligne par changement ; la plus récente fait foi.',
   'Ajout seul : plusieurs lignes par écart sont normales (le « pourquoi » peut changer) ; la plus récente fait foi.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

-- Comme 088 : PAS de poser_listes_fermees() ; chaque table a reçu ses listes du socle et son « par où » plus haut ; ici : la liste des tables du journal (verrou pris plus haut) et l'identifiant figé.
select public.poser_liste_tables_journal();
select public.poser_id_fige('ecarts_lecture');
select public.poser_id_fige('ecarts_causes');

select public.remplir_mode_emploi();
-- Rien de ces deux tables ne se saisit dans un tableau de données : un écart est enregistré par l'écran de correction du module concerné, le « pourquoi » par l'écran de la lecture de l'IA.
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Les écarts de lecture s''enregistrent depuis l''écran où la personne corrige ce que l''IA a lu, pas dans un tableau de données.'
 where objet in ('ecarts_lecture', 'ecarts_causes');
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
