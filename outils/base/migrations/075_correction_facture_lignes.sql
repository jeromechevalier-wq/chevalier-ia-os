-- 075 : corriger à la main ce qui a été lu sur une facture, partie LIGNES (M16, PR 1b, 09/12/2026).
-- PAS ENCORE INSTALLÉE. Installation : après 074, avec l'accord du propriétaire, une sauvegarde avant et une répétition à blanc ; l'espace pilote prévenu.
--
-- Décisions du propriétaire (09/12/2026), tenues ici par la base :
--   * la valeur lue n'est JAMAIS écrasée : lignes_facture_lues ne change pas ; la correction s'AJOUTE dans factures_corrections (074) et la valeur courante
--     est rangée à côté, dans une table d'état (lignes_facture_corrigees) ;
--   * retirer une ligne = aucun bouton : on la corrige (désignation effacée ou « – », montants à 0) ; une ligne vide n'est plus dans lignes_facture
--     (ni acceptation, ni hausses), elle reste dans lignes_facture_detail ;
--   * la personne a le dernier mot : les contrôles AVERTISSENT ; seuls une erreur de format et un verrou d'état refusent.
--
-- Ce que fait ce fichier :
--   1. lignes_facture_corrigees (SOURCE) : une ligne par ligne de facture corrigée ; une colonne par champ (valeur courante), champs_corriges (les champs
--      actuellement corrigés ; « corrigé en vide » = champ présent et valeur vide). Écrite seulement par les fonctions ci-dessous (cadenas).
--   2. Vues : lignes_facture_detail (TOUTES les lignes en cours, valeurs courantes, valeurs lues, champs corrigés, ligne_vide) ; lignes_facture (MÊMES colonnes
--      qu'en 004, sans les lignes vides) ; la vue factures (MÊMES colonnes, copie de 074) : lignes_etat et lignes_somme_ht somment les lignes corrigées ;
--      v_lignes_corrections_en_vigueur (l'historique rejoué : ce que la table d'état doit contenir).
--   3. Fonctions de la porte : corriger_ligne, revenir_valeur_lue (074, étendue aux lignes et aux lots), lignes_semblables. Rôle porte seulement.
--   4. Verrous : ligne contestée, « à négocier » ou au prix accepté : code, unité, quantité, prix, remise et montant refusés (ligne_verrouillee_etat).
--   5. remplacer_lignes_facture (005) refuse dès qu'une correction de ligne est en vigueur (lignes_corrigees_a_la_main) ; le même refus est posé sur la table
--      des lignes lues (archiver une ligne corrigée). rattacher_lignes_facture_interne (005) : une ligne sans désignation arrête l'acceptation proprement.
--
-- PAS dans ce fichier (migration suivante, « 1c ») : AJOUTER une ligne à la main (ajouter_ligne, genre ajout_ligne). La colonne ajoutee_a_la_main existe
-- déjà (toujours « faux » ici, le cadenas refuse « vrai ») pour que les vues gardent leurs colonnes.
--
-- CHANGEMENTS DE COMPORTEMENT à annoncer : (a) un robot qui remplace les lignes d'une facture dont une ligne est corrigée est refusé
-- (lignes_corrigees_a_la_main) ; (b) une ligne LUE « vide » (désignation « – » ou « - », montant et prix à 0 ou vides) n'est plus dans lignes_facture.
--
-- REJEU : tout rejeu va jusqu'à la DERNIÈRE migration. APRÈS un rejeu de 004, 005, 007 (droits), 011 ou 074 (qui redéfinissent lignes_facture, la vue factures,
-- remplacer_lignes_facture, rattacher_lignes_facture_interne ou revenir_valeur_lue), REJOUER 075. Les vues lignes_facture et factures gardent EXACTEMENT
-- leurs colonnes : un rejeu de 004 reste possible ; les colonnes nouvelles sont dans lignes_facture_detail. Aucune ligne existante n'est modifiée. Rejouable.
-- Retour arrière : restaurer la sauvegarde prise juste avant.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.correction_facture_entete()') is null or to_regprocedure('public.revenir_valeur_lue(uuid, uuid, text, uuid, text, uuid)') is null then
    raise exception '075 demande la migration 074';
  end if;
  if to_regclass('public.contestations') is null or to_regclass('public.decisions_hausses') is null then
    raise exception '075 demande les migrations 051 et 052';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La table d'état (source) : la valeur COURANTE des champs corrigés d'une ligne
create or replace function public.liste_champs_ligne_facture() returns text[]
language sql immutable parallel safe as $$
  select array['ligne_reference', 'ligne_designation', 'ligne_quantite', 'ligne_unite', 'ligne_prix_unitaire_ht', 'ligne_remise_pct', 'ligne_montant_ht', 'ligne_taux_tva']::text[]
$$;

create table if not exists public.lignes_facture_corrigees (
  id uuid primary key default gen_random_uuid(),
  ligne_id uuid not null,            -- la ligne lue (pas de clé étrangère : la migration suivante y rangera aussi les lignes ajoutées à la main ; le cadenas vérifie)
  facture_id uuid not null,
  ajoutee_a_la_main boolean not null default false,
  -- La valeur courante de chaque champ CORRIGÉ (les autres colonnes restent vides : la valeur lue fait foi).
  reference_fournisseur text check (reference_fournisseur is null or char_length(reference_fournisseur) <= 120),
  designation text check (designation is null or char_length(designation) <= 300),
  designation_normalisee text generated always as (public.normaliser_texte(designation)) stored,
  quantite numeric,
  unite text check (unite is null or char_length(unite) <= 20),
  unite_normalisee text generated always as (public.normaliser_unite(unite)) stored,
  prix_unitaire_ht numeric,
  remise_pct numeric check (remise_pct is null or (remise_pct >= 0 and remise_pct <= 100)),
  montant_ht numeric,
  taux_tva numeric check (taux_tva is null or (taux_tva >= 0 and taux_tva <= 100)),
  -- Les champs actuellement corrigés (un champ remis à la valeur lue en sort). Corrigé en vide : le champ est ici et sa colonne est vide.
  champs_corriges text[] not null default '{}'::text[] check (champs_corriges <@ public.liste_champs_ligne_facture())
);
select public.poser_socle('lignes_facture_corrigees');
-- Une quantité, un prix ou un montant de 11 chiffres ou plus ferait déborder les colonnes numeric(12,2) des vues : refusé (corriger_ligne répond « correction_invalide »).
alter table public.lignes_facture_corrigees drop constraint if exists lignes_facture_corrigees_quantite_borne;
alter table public.lignes_facture_corrigees add constraint lignes_facture_corrigees_quantite_borne check (quantite is null or abs(quantite) < 10000000000);
alter table public.lignes_facture_corrigees drop constraint if exists lignes_facture_corrigees_prix_borne;
alter table public.lignes_facture_corrigees add constraint lignes_facture_corrigees_prix_borne check (prix_unitaire_ht is null or abs(prix_unitaire_ht) < 10000000000);
alter table public.lignes_facture_corrigees drop constraint if exists lignes_facture_corrigees_montant_borne;
alter table public.lignes_facture_corrigees add constraint lignes_facture_corrigees_montant_borne check (montant_ht is null or abs(montant_ht) < 10000000000);
alter table public.lignes_facture_corrigees drop constraint if exists lignes_facture_corrigees_facture_fk;
alter table public.lignes_facture_corrigees add constraint lignes_facture_corrigees_facture_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
create unique index if not exists lignes_facture_corrigees_ligne_unique on public.lignes_facture_corrigees (espace_id, ligne_id);
create index if not exists lignes_facture_corrigees_facture_idx on public.lignes_facture_corrigees (espace_id, facture_id);

-- Le cadenas : la table ne s'écrit que par les fonctions de la porte (même marque que 074 ; jamais un rôle de robot), la ligne visée est une ligne lue de la
-- facture, et sa clé ne change plus.
create or replace function public.lignes_facture_corrigees_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_porte boolean := coalesce(current_setting('app.m16_porte', true), '') = '1'
                     and not (pg_has_role(current_user, 'robot_reflets', 'member') or pg_has_role(current_user, 'robot_lecture', 'member')
                              or pg_has_role(current_user, 'robot_courrier', 'member') or pg_has_role(current_user, 'indicateurs', 'member'));
begin
  if not v_porte then
    raise exception 'Une ligne de facture se corrige par la fiche de la facture' using errcode = 'P0001', detail = 'correction_hors_porte';
  end if;
  if new.ajoutee_a_la_main then
    raise exception 'Ajouter une ligne à la main n''est pas encore possible avec cette base' using errcode = 'P0001', detail = 'lignes_ajoutees_pas_installees';
  end if;
  if tg_op = 'UPDATE' then
    if (new.ligne_id, new.facture_id) is distinct from (old.ligne_id, old.facture_id) or new.archive_le is distinct from old.archive_le then
      raise exception 'Cette ligne ne change ni de facture ni de ligne' using errcode = 'P0001', detail = 'cle_metier_figee';
    end if;
  elsif not exists (select 1 from public.lignes_facture_lues l where l.id = new.ligne_id and l.facture_id = new.facture_id and l.archive_le is null) then
    raise exception 'Correction refusée : cette ligne n''est pas une ligne en cours de cette facture' using errcode = 'P0001', detail = 'ligne_introuvable';
  end if;
  return new;
end $$;
drop trigger if exists ab_lignes_corrigees_garde on public.lignes_facture_corrigees;
create trigger ab_lignes_corrigees_garde before insert or update on public.lignes_facture_corrigees for each row execute function public.lignes_facture_corrigees_garde();

-- ------------------------------------------------------------------ 2. Les vues de lignes
-- Une ligne VIDE (« retirée » sans bouton) : désignation vide ou « – », ET montant et prix à 0 ou vides. Écrit une seule fois, pour la vue de détail et pour
-- la somme des lignes de la vue factures. Sans « set search_path » : c'est voulu, pour qu'elle s'intègre dans les vues (comme les aides de 074).
-- Une désignation « vide » : rien, ou un simple tiret. La liste est écrite ici, une seule fois.
create or replace function public.designation_est_vide(p_designation text) returns boolean
language sql immutable parallel safe as $$
  select btrim(coalesce(p_designation, '')) in ('', '–', '-', '—')
$$;
create or replace function public.ligne_facture_est_vide(p_designation text, p_montant_ht numeric, p_prix_unitaire_ht numeric)
returns boolean
language sql immutable parallel safe as $$
  select public.designation_est_vide(p_designation) and coalesce(p_montant_ht, 0) = 0 and coalesce(p_prix_unitaire_ht, 0) = 0
$$;
-- 2.1 TOUTES les lignes en cours d'une facture : la valeur courante (corrigée si le champ est corrigé, sinon lue), la valeur lue à côté, les champs corrigés.
-- ligne_vide : désignation vide, « – » ou « - », ET montant et prix unitaire vides ou à 0 (une ligne « retirée » par la personne, ou lue ainsi).
-- La fiche de la facture lit cette vue ; les vues de prix lisent lignes_facture (sans les lignes vides).
create or replace view public.lignes_facture_detail with (security_invoker = true) as
select x.id, x.facture_id, x."position", x.reference_fournisseur, x.designation, x.designation_normalisee, x.quantite, x.unite, x.unite_normalisee,
       x.prix_unitaire_ht, x.remise_pct, x.montant_ht, x.taux_tva, x.article_fournisseur_id, x.created_at,
       x.ajoutee_a_la_main, x.champs_corriges,
       x.valeur_lue_reference_fournisseur, x.valeur_lue_designation, x.valeur_lue_quantite, x.valeur_lue_unite, x.valeur_lue_prix_unitaire_ht,
       x.valeur_lue_remise_pct, x.valeur_lue_montant_ht, x.valeur_lue_taux_tva,
       public.ligne_facture_est_vide(x.designation, x.montant_ht, x.prix_unitaire_ht) as ligne_vide
from (
  select l.id, l.facture_id, l."position",
         case when 'ligne_reference' = any (c.champs_corriges) then c.reference_fournisseur else l.reference_fournisseur end as reference_fournisseur,
         case when 'ligne_designation' = any (c.champs_corriges) then c.designation else l.designation end as designation,
         case when 'ligne_designation' = any (c.champs_corriges) then c.designation_normalisee else l.designation_normalisee end as designation_normalisee,
         case when 'ligne_quantite' = any (c.champs_corriges) then c.quantite else l.quantite end as quantite,
         case when 'ligne_unite' = any (c.champs_corriges) then c.unite else l.unite end as unite,
         case when 'ligne_unite' = any (c.champs_corriges) then c.unite_normalisee else l.unite_normalisee end as unite_normalisee,
         case when 'ligne_prix_unitaire_ht' = any (c.champs_corriges) then c.prix_unitaire_ht else l.prix_unitaire_ht end as prix_unitaire_ht,
         case when 'ligne_remise_pct' = any (c.champs_corriges) then c.remise_pct else l.remise_pct end as remise_pct,
         case when 'ligne_montant_ht' = any (c.champs_corriges) then c.montant_ht else l.montant_ht end as montant_ht,
         case when 'ligne_taux_tva' = any (c.champs_corriges) then c.taux_tva else l.taux_tva end as taux_tva,
         a.article_fournisseur_id, l.cree_le as created_at,
         coalesce(c.ajoutee_a_la_main, false) as ajoutee_a_la_main, coalesce(c.champs_corriges, '{}'::text[]) as champs_corriges,
         l.reference_fournisseur as valeur_lue_reference_fournisseur, l.designation as valeur_lue_designation, l.quantite as valeur_lue_quantite,
         l.unite as valeur_lue_unite, l.prix_unitaire_ht as valeur_lue_prix_unitaire_ht, l.remise_pct as valeur_lue_remise_pct,
         l.montant_ht as valeur_lue_montant_ht, l.taux_tva as valeur_lue_taux_tva
    from public.lignes_facture_lues l
    -- « et même facture » : toujours vrai (le cadenas le garantit) ; écrit ici pour que la lecture d'UNE facture passe par l'index (espace, facture)
    -- de la table d'état au lieu de la relire en entier (mesuré : sans cela, la vue factures était 100 fois plus lente avec 5 % de lignes corrigées).
    left join public.lignes_facture_corrigees c on c.ligne_id = l.id and c.facture_id = l.facture_id
    left join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null
   where l.archive_le is null
) x;

-- 2.2 lignes_facture : EXACTEMENT les colonnes de 004 (id, facture_id et position viennent tels quels des lignes lues), valeurs courantes, sans les lignes vides.
create or replace view public.lignes_facture with (security_invoker = true) as
select d.id, d.facture_id, d."position", d.reference_fournisseur, d.designation, d.designation_normalisee, d.quantite, d.unite, d.unite_normalisee,
       d.prix_unitaire_ht, d.remise_pct, d.montant_ht, d.taux_tva, d.article_fournisseur_id, d.created_at
from public.lignes_facture_detail d
where not d.ligne_vide;

-- 2.3 L'historique rejoué : pour chaque champ de ligne, la dernière écriture ; elle compte si c'est une correction (pas un retour à la valeur lue).
-- La table d'état doit dire la même chose (contrôle de cohérence, test 75) ; la fiche y lit aussi le lot d'une correction (pour l'annuler d'un geste).
create or replace view public.v_lignes_corrections_en_vigueur with (security_invoker = true) as
select d.facture_id, d.ligne_id, d.champ, d.valeur, d.valeur_lue, d.id as correction_id, d.lot_id, d.cree_par as qui, coalesce(d.corrige_le, d.cree_le) as quand, d.par_ou
from (select distinct on (c.ligne_id, c.champ) c.*
        from public.factures_corrections c
       where c.archive_le is null and c.ligne_id is not null and c.champ is not null
       order by c.ligne_id, c.champ, c.rang desc) d
where d.genre = 'correction';

-- 2.4 La vue factures : MÊMES colonnes, même ordre (copie de 074, mot pour mot ; seule la somme des lignes change : elle lit lignes_facture, donc les
-- valeurs corrigées, sans les lignes vides).
create or replace view public.factures with (security_invoker = true) as
select v.id, v.chantier_id, v.fournisseur, v.numero, v.date_facture, v.montant_ht, v.montant_tva, v.montant_ttc,
       v.statut, v.motif_refus, v.date_decision, v.decide_par, v.fichier_path, v.email_expediteur, v.email_message_id, v.created_at,
       v.extraction, v.extraction_erreur, v.alertes_a_la_decision, v.acceptee_malgre_alerte, v.motif_acceptation,
       v.fournisseur_siren, v.numero_normalise, v.iban_normalise, v.decide_par_id, v.fournisseur_id, v.etablissement_id, v.type_document,
       case when lg.n = 0 then 'non_lues'
            when v.montant_ht is null or lg.somme is null then 'lues'
            when abs((case when v.type_document = 'avoir' then abs(lg.somme) else lg.somme end) - v.montant_ht) <= 0.01 * (lg.n + 1) then 'lues'
            else 'somme_ecart' end::text as lignes_etat,
       -- 075 : une somme trop grande pour la colonne ne casse jamais la lecture de la vue (elle s'affiche vide).
       case when lg.n = 0 or abs(lg.somme) >= 10000000000 then null else round(lg.somme, 2) end::numeric(12,2) as lignes_somme_ht,
       v.archivee_le, v.archivee_par, v.courriel_id
from (
  select i.id, i.chantier_id,
         case when c.a_fournisseur then c.fournisseur else s.fournisseur end as fournisseur,
         case when c.a_numero then c.numero else s.numero end as numero,
         case when c.a_date then c.date_facture::date else s.date_facture end as date_facture,
         case when c.a_ht then c.montant_ht::numeric(12,2) else s.montant_ht end as montant_ht,
         case when c.a_tva then c.montant_tva::numeric(12,2) else s.montant_tva end as montant_tva,
         case when c.a_ttc then c.montant_ttc::numeric(12,2) else s.montant_ttc end as montant_ttc,
         (case d.decision when 'accepter' then 'acceptee' when 'refuser' then 'refusee' else 'a_valider' end)::public.statut_facture as statut,
         case when d.decision in ('accepter', 'refuser') then d.motif_refus end as motif_refus,
         case when d.decision in ('accepter', 'refuser') then d.decide_le end as date_decision,
         case when d.decision in ('accepter', 'refuser') then d.decide_par end as decide_par,
         s.fichier_path, s.email_expediteur, s.email_message_id, i.cree_le as created_at, s.extraction, s.extraction_erreur,
         case when d.decision in ('accepter', 'refuser') then d.alertes_a_la_decision end as alertes_a_la_decision,
         coalesce(case when d.decision in ('accepter', 'refuser') then d.acceptee_malgre_alerte end, false) as acceptee_malgre_alerte,
         case when d.decision in ('accepter', 'refuser') then d.motif_acceptation end as motif_acceptation,
         i.fournisseur_siren, i.numero_normalise, s.iban_normalise,
         case when d.decision in ('accepter', 'refuser') then d.decide_par_id end as decide_par_id,
         i.fournisseur_id, i.etablissement_id,
         case when c.a_type then c.type_document else coalesce(s.type_document, 'facture') end as type_document,
         i.archive_le as archivee_le, i.archive_par as archivee_par, s.courriel_id
  from public.factures_identite i
  left join lateral (
    select d0.* from public.factures_decisions d0 where d0.facture_id = i.id order by d0.rang desc limit 1
  ) d on true
  left join lateral (
    select s0.* from public.factures_scans s0
    where s0.facture_id = i.id
    order by (d.decision not in ('accepter', 'refuser') or d.decision is null or s0.copie_le <= d.decide_le) desc, s0.rang desc
    limit 1
  ) s on true
  left join lateral (
    -- x : la dernière ligne qui peut compter pour chaque champ (corrections_entete_dernieres) ; elle compte si c'est une correction (pas un retour à la valeur
    -- lue) écrite par les fonctions de la porte, ou, pour l'ancien chemin, si elle est plus récente que le scan affiché ou si ce scan n'a rien lu (011).
    select coalesce(bool_or(x.champ = 'fournisseur' and (x.regle_m16 or s.copie_le is null or s.fournisseur is null or x.quand >= s.copie_le)), false) as a_fournisseur,
           max(x.valeur) filter (where x.champ = 'fournisseur') as fournisseur,
           coalesce(bool_or(x.champ = 'numero' and (x.regle_m16 or s.copie_le is null or s.numero is null or x.quand >= s.copie_le)), false) as a_numero,
           max(x.valeur) filter (where x.champ = 'numero') as numero,
           coalesce(bool_or(x.champ = 'date_facture' and (x.regle_m16 or s.copie_le is null or s.date_facture is null or x.quand >= s.copie_le)), false) as a_date,
           max(x.valeur) filter (where x.champ = 'date_facture') as date_facture,
           coalesce(bool_or(x.champ = 'montant_ht' and (x.regle_m16 or s.copie_le is null or s.montant_ht is null or x.quand >= s.copie_le)), false) as a_ht,
           max(x.valeur) filter (where x.champ = 'montant_ht') as montant_ht,
           coalesce(bool_or(x.champ = 'montant_tva' and (x.regle_m16 or s.copie_le is null or s.montant_tva is null or x.quand >= s.copie_le)), false) as a_tva,
           max(x.valeur) filter (where x.champ = 'montant_tva') as montant_tva,
           coalesce(bool_or(x.champ = 'montant_ttc' and (x.regle_m16 or s.copie_le is null or s.montant_ttc is null or x.quand >= s.copie_le)), false) as a_ttc,
           max(x.valeur) filter (where x.champ = 'montant_ttc') as montant_ttc,
           coalesce(bool_or(x.champ = 'type_document' and (x.regle_m16 or s.copie_le is null or s.type_document is null or x.quand >= s.copie_le)), false) as a_type,
           max(x.valeur) filter (where x.champ = 'type_document') as type_document
    from public.corrections_entete_dernieres(i.id) x
    where x.genre = 'correction'
  ) c on true
) v
left join lateral (
  -- 075 : les valeurs corrigées, sans les lignes vides : la même chose que la vue lignes_facture, écrite ici sans passer par le lien vers l'article
  -- (inutile pour une somme ; mesuré : six fois plus rapide sur la liste des factures). Le test 75 vérifie que les deux disent pareil.
  select count(*)::integer as n, sum(m.montant_ht) as somme
  from public.lignes_facture_lues l
  left join public.lignes_facture_corrigees c on c.ligne_id = l.id and c.facture_id = l.facture_id
  cross join lateral (select case when 'ligne_designation' = any (c.champs_corriges) then c.designation else l.designation end as designation,
                             case when 'ligne_montant_ht' = any (c.champs_corriges) then c.montant_ht else l.montant_ht end as montant_ht,
                             case when 'ligne_prix_unitaire_ht' = any (c.champs_corriges) then c.prix_unitaire_ht else l.prix_unitaire_ht end as prix_unitaire_ht) m
  where l.facture_id = v.id and l.archive_le is null
    and not public.ligne_facture_est_vide(m.designation, m.montant_ht, m.prix_unitaire_ht)
) lg on true;

-- ------------------------------------------------------------------ 3. Trou fermé : une ligne corrigée ne se remplace plus (ni par la fonction, ni en direct)
-- 3.1 Sur la table des lignes lues : archiver une ligne dont un champ est corrigé est refusé, quel que soit le rôle.
create or replace function public.lignes_lues_corrigees_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if new.archive_le is not null and old.archive_le is null
     and exists (select 1 from public.lignes_facture_corrigees c where c.ligne_id = old.id and cardinality(c.champs_corriges) > 0) then
    raise exception 'Cette ligne a été corrigée à la main : elle ne se remplace plus' using errcode = 'P0001', detail = 'lignes_corrigees_a_la_main';
  end if;
  return new;
end $$;
drop trigger if exists ac_lignes_corrigees_garde on public.lignes_facture_lues;
create trigger ac_lignes_corrigees_garde before update on public.lignes_facture_lues for each row execute function public.lignes_lues_corrigees_garde();

-- 3.2 remplacer_lignes_facture : corps de 005, mot pour mot ; seul le refus « lignes corrigées à la main » est ajouté (mêmes paramètres, droits gardés).
create or replace function public.remplacer_lignes_facture(p_facture_id uuid, p_lignes jsonb, p_qui text, p_qui_id uuid default null)
returns integer language plpgsql
set search_path = public, pg_temp as $$
declare v_avant jsonb; v_n integer; v_scan uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Lignes : l''identité de la personne (qui) est obligatoire';
  end if;
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array' then
    raise exception 'Lignes : un tableau JSON est attendu';
  end if;
  perform 1 from public.factures_identite where id = p_facture_id for update;
  if not found then raise exception 'Facture introuvable : %', p_facture_id; end if;
  if public.statut_de_facture(p_facture_id) <> 'a_valider' then
    raise exception 'Facture déjà décidée : ses lignes ne peuvent plus changer';
  end if;
  -- 075 : une correction de ligne en vigueur (ou une ligne ajoutée à la main) : les lignes ne se remplacent plus.
  if exists (select 1 from public.lignes_facture_corrigees c
              where c.facture_id = p_facture_id and (c.ajoutee_a_la_main or cardinality(c.champs_corriges) > 0)) then
    raise exception 'Les lignes de cette facture ont été corrigées à la main : elles ne se remplacent plus' using errcode = 'P0001', detail = 'lignes_corrigees_a_la_main';
  end if;
  select coalesce(jsonb_agg(to_jsonb(l) order by l.position), '[]'::jsonb) into v_avant from public.lignes_facture_detail l where l.facture_id = p_facture_id;   -- 075 : le détail, pour que le journal garde aussi les lignes vides
  -- Les anciennes lignes et leurs liens sont ARCHIVÉS (jamais effacés).
  update public.lignes_facture_articles a set archive_le = now()
   where a.archive_le is null and a.ligne_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id and l.archive_le is null);
  update public.lignes_facture_lues set archive_le = now() where facture_id = p_facture_id and archive_le is null;
  select s.id into v_scan from public.factures_scans s where s.facture_id = p_facture_id order by s.rang desc limit 1;
  insert into public.lignes_facture_lues
    (facture_id, scan_id, position, reference_fournisseur, designation, quantite, unite, prix_unitaire_ht, remise_pct, montant_ht, taux_tva)
  select p_facture_id, v_scan, e.ord::integer,
         nullif(btrim(e.val ->> 'reference_fournisseur'), ''),
         e.val ->> 'designation',
         nullif(e.val ->> 'quantite', '')::numeric,
         nullif(btrim(e.val ->> 'unite'), ''),
         nullif(e.val ->> 'prix_unitaire_ht', '')::numeric,
         nullif(e.val ->> 'remise_pct', '')::numeric,
         nullif(e.val ->> 'montant_ht', '')::numeric,
         nullif(e.val ->> 'taux_tva', '')::numeric
  from jsonb_array_elements(p_lignes) with ordinality as e(val, ord);
  get diagnostics v_n = row_count;
  perform public.journaliser_modification('lignes_facture', p_facture_id, 'remplacement des lignes', p_qui, p_qui_id, v_avant, p_lignes);
  return v_n;
end $$;

-- 3.3 Le rattachement à l'acceptation : corps de 005, mot pour mot ; seul le refus d'une ligne SANS désignation est ajouté (un article a toujours un nom).
-- Les lignes vides ne sont pas dans lignes_facture : elles ne créent aucun article.
create or replace function public.rattacher_lignes_facture_interne(p_facture_id uuid, p_four uuid, p_qui text, p_qui_id uuid)
returns integer language plpgsql
set search_path = public, pg_temp as $$
declare v_n integer := 0; l record; v_art uuid;
begin
  if p_four is null then
    raise exception 'Acceptation annulée : rattachement des lignes impossible (fournisseur inconnu)' using errcode = 'P0001', detail = 'rattachement_impossible';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('articles:' || p_four::text, 0));
  perform set_config('app.rattachement_interne', p_facture_id::text, true);
  for l in select * from public.lignes_facture where facture_id = p_facture_id order by position loop
    -- 075 : désignation effacée (ou « – ») mais montant ou prix non nul.
    if public.designation_est_vide(l.designation) then
      raise exception 'Acceptation annulée : la ligne % n''a pas de désignation (donne-lui un nom, ou mets son montant et son prix à 0 pour la retirer)', l.position
        using errcode = 'P0001', detail = 'ligne_sans_designation', hint = l.position::text;
    end if;
    v_art := public.article_pour_ligne(p_four, l.reference_fournisseur, l.designation, l.unite, l.designation_normalisee, l.unite_normalisee, p_qui, p_qui_id);
    if v_art is null then
      raise exception 'Acceptation annulée : rattachement impossible de la ligne % (article introuvable)', l.position
        using errcode = 'P0001', detail = 'rattachement_impossible';
    end if;
    perform public.lier_ligne_article(l.id, v_art);
    v_n := v_n + 1;
  end loop;
  perform set_config('app.rattachement_interne', '', true);
  if v_n > 0 then
    perform public.journaliser_modification('lignes_facture', p_facture_id, 'rattachement a l''acceptation', p_qui, p_qui_id, null,
      jsonb_build_object('lignes_rattachees', v_n, 'fournisseur_id', p_four));
  end if;
  return v_n;
end $$;

-- ------------------------------------------------------------------ 4. Aides de lecture des fonctions de la porte
-- Le VERROU D'ÉTAT d'une ligne (décision de Jérôme) : il ne tient QUE tant que la contestation, la négociation ou la décision est EN COURS. Une fois
-- close ou archivée, la ligne se corrige de nouveau, avec un avertissement (« les hausses et le suivi seront recalculés »).
--   * contestation en cours (051) : non archivée et sans résultat noté ;
--   * négociation en cours (052) : décision « à négocier » non archivée et sans résultat noté ;
--   * prix accepté depuis la facture (051) : tant que cette décision « acceptée » est en vigueur (non archivée) ; la décision ne garde pas la ligne, le journal si.
-- lignes_origines_suivi rend, pour une facture, les lignes d'origine de ces suivis, avec leur article et « en cours » ou non.
create or replace function public.lignes_origines_suivi(p_facture_id uuid) returns table(ligne_id uuid, article_fournisseur_id uuid, en_cours boolean)
language sql stable
set search_path = public, pg_temp as $$
  select c.ligne_id, c.article_fournisseur_id,
         c.archive_le is null and not exists (select 1 from public.resultats_contestations r where r.contestation_id = c.id and r.archive_le is null)
    from public.contestations c where c.facture_id = p_facture_id
  union all
  select d.ligne_origine_id, d.article_fournisseur_id,
         d.archive_le is null and d.decision = 'a_negocier'
         and not exists (select 1 from public.resultats_decisions r where r.decision_id = d.id and r.archive_le is null)
    from public.decisions_hausses d where d.facture_origine_id = p_facture_id
  union all
  select l.id, d.article_fournisseur_id, d.archive_le is null
    from public.lignes_facture_lues l
    join public.journal_modifications j on j.table_nom = 'decisions_hausses' and j.action = 'creation'
                                       and j.apres ->> 'decision' = 'acceptee' and j.apres ->> 'ligne_id' = l.id::text
    join public.decisions_hausses d on d.id = j.enregistrement_id
   where l.facture_id = p_facture_id
$$;

-- La ligne est-elle touchée par un de ces suivis ? Elle l'est si elle en est la ligne d'origine, si elle est reliée au même article, ou (ligne « sœur » pas
-- encore reliée) si elle a le même code normalisé que la ligne d'origine, ou, sans code, la même désignation et la même unité normalisées.
-- p_en_cours = vrai : seulement les suivis en cours (le verrou) ; faux : seulement les suivis clos ou archivés (l'avertissement).
create or replace function public.ligne_dans_un_suivi(p_ligne_id uuid, p_en_cours boolean) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select exists (
    select 1
      from public.lignes_facture_detail m
      join public.lignes_origines_suivi(m.facture_id) o on o.en_cours = p_en_cours
      left join public.lignes_facture_detail g on g.id = o.ligne_id
     where m.id = p_ligne_id
       and (o.ligne_id = m.id
            or m.article_fournisseur_id = o.article_fournisseur_id
            or (m.article_fournisseur_id is null and g.id is not null
                and ((public.normaliser_reference(m.reference_fournisseur) is not null
                      and public.normaliser_reference(m.reference_fournisseur) = public.normaliser_reference(g.reference_fournisseur))
                     or (public.normaliser_reference(m.reference_fournisseur) is null and public.normaliser_reference(g.reference_fournisseur) is null
                         and m.designation_normalisee is not distinct from g.designation_normalisee
                         and m.unite_normalisee is not distinct from g.unite_normalisee)))))
$$;

create or replace function public.ligne_verrouillee_etat(p_ligne_id uuid) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select public.ligne_dans_un_suivi(p_ligne_id, true)
$$;

-- Sur une ligne verrouillée, le taux de TVA se corrige toujours ; la désignation aussi, SAUF si la ligne n'a ni code ni lien vers un article : sa désignation
-- est alors ce qui la rattache à son article, elle ne bouge pas non plus.
create or replace function public.ligne_champ_permis_sous_verrou(p_ligne_id uuid, p_champ text) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select p_champ = 'ligne_taux_tva'
      or (p_champ = 'ligne_designation'
          and exists (select 1 from public.lignes_facture_detail d
                       where d.id = p_ligne_id
                         and (public.normaliser_reference(d.reference_fournisseur) is not null or d.article_fournisseur_id is not null)))
$$;

-- Les AUTRES lignes de la même facture « semblables » à celle-ci : même code fournisseur affiché (normalisé des deux côtés) ; si la ligne n'a pas de code,
-- les lignes sans code de même désignation LUE (minuscules, sans accents, espaces compactés). La base choisit, jamais l'appelant.
create or replace function public.lignes_semblables_liste(p_ligne_id uuid) returns table(ligne_id uuid, critere text, cle text)
language sql stable
set search_path = public, pg_temp as $$
  with moi as (
    select d.facture_id, public.normaliser_reference(d.reference_fournisseur) as code, public.normaliser_texte(d.valeur_lue_designation) as des
      from public.lignes_facture_detail d where d.id = p_ligne_id)
  select d.id, case when m.code is not null then 'code' else 'designation_lue' end, coalesce(m.code, m.des)
    from moi m
    join public.lignes_facture_detail d on d.facture_id = m.facture_id and d.id <> p_ligne_id
   where (m.code is not null and public.normaliser_reference(d.reference_fournisseur) = m.code)
      or (m.code is null and public.normaliser_reference(d.reference_fournisseur) is null and public.normaliser_texte(d.valeur_lue_designation) = m.des)
$$;

-- Ce que l'écran affiche à côté de la case « appliquer aux autres lignes » : { critere, cle, nombre }.
create or replace function public.lignes_semblables(p_ligne_id uuid) returns jsonb
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_code text; v_des text; v_n integer;
begin
  select public.normaliser_reference(d.reference_fournisseur), public.normaliser_texte(d.valeur_lue_designation) into v_code, v_des
    from public.lignes_facture_detail d where d.id = p_ligne_id;
  if not found then
    raise exception 'Ligne de facture introuvable' using errcode = 'P0001', detail = 'ligne_introuvable';
  end if;
  select count(*) into v_n from public.lignes_semblables_liste(p_ligne_id);
  return jsonb_build_object('critere', case when v_code is not null then 'code' else 'designation_lue' end, 'cle', coalesce(v_code, v_des), 'nombre', v_n);
end $$;

-- Range dans la table d'état la valeur courante d'un champ (corrigé), ou l'en retire (retour à la valeur lue). Appelée par les deux fonctions de la porte,
-- sous leur marque ; la valeur vient de la ligne d'historique (déjà contrôlée et mise en forme par le déclencheur de 074).
create or replace function public.lignes_corrigees_ecrire(p_facture_id uuid, p_ligne_id uuid, p_champ text, p_valeur text, p_corrige boolean) returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.lignes_facture_corrigees c where c.ligne_id = p_ligne_id) then
    insert into public.lignes_facture_corrigees (ligne_id, facture_id) values (p_ligne_id, p_facture_id);
  end if;
  update public.lignes_facture_corrigees c set
    reference_fournisseur = case when p_champ = 'ligne_reference' then (case when p_corrige then p_valeur end) else c.reference_fournisseur end,
    designation = case when p_champ = 'ligne_designation' then (case when p_corrige then p_valeur end) else c.designation end,
    quantite = case when p_champ = 'ligne_quantite' then (case when p_corrige then p_valeur::numeric end) else c.quantite end,
    unite = case when p_champ = 'ligne_unite' then (case when p_corrige then p_valeur end) else c.unite end,
    prix_unitaire_ht = case when p_champ = 'ligne_prix_unitaire_ht' then (case when p_corrige then p_valeur::numeric end) else c.prix_unitaire_ht end,
    remise_pct = case when p_champ = 'ligne_remise_pct' then (case when p_corrige then p_valeur::numeric end) else c.remise_pct end,
    montant_ht = case when p_champ = 'ligne_montant_ht' then (case when p_corrige then p_valeur::numeric end) else c.montant_ht end,
    taux_tva = case when p_champ = 'ligne_taux_tva' then (case when p_corrige then p_valeur::numeric end) else c.taux_tva end,
    champs_corriges = case when p_corrige then (select array_agg(distinct x order by x) from unnest(c.champs_corriges || p_champ) x)
                           else array_remove(c.champs_corriges, p_champ) end
  where c.ligne_id = p_ligne_id;
end $$;

-- Les avertissements d'une correction de ligne : ceux de la facture (074 : acceptée ou refusée, HT + TVA ≠ TTC, somme des lignes ≠ HT, doublon possible),
-- plus « ligne_sans_designation » si une des lignes touchées n'a plus de nom alors qu'elle porte un montant ou un prix.
create or replace function public.avertissements_correction_ligne(p_facture_id uuid, p_lignes uuid[], out avertissements text[], out autre_facture_id uuid)
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  select a.avertissements, a.autre_facture_id into avertissements, autre_facture_id from public.avertissements_correction_facture(p_facture_id, null, null) a;
  if exists (select 1 from public.lignes_facture_detail d
              where d.id = any (p_lignes) and not d.ligne_vide and public.designation_est_vide(d.designation)) then
    avertissements := array_append(avertissements, 'ligne_sans_designation'::text);
  end if;
  -- Une ligne dont la contestation, la négociation ou la décision est close ou archivée se corrige, mais on prévient : les hausses et le suivi sont recalculés.
  if exists (select 1 from unnest(p_lignes) x where public.ligne_dans_un_suivi(x, false)) then
    avertissements := array_append(avertissements, 'hausses_et_suivi_recalcules'::text);
  end if;
end $$;

-- ------------------------------------------------------------------ 5. Les fonctions de la porte (droits de l'appelant ; « qui », « par où » et l'espace viennent de la porte)
-- Corriger un champ d'une ligne. Réponse : { ok, avertissements, correction_id, lot_id, ligne_id, facture_id, champ, valeur, valeur_lue, lignes_touchees,
-- autres_lignes_touchees, lignes_ignorees, ligne_vide, autre_facture_id }. Refus (P0001, detail), dans l'ordre : voie_refusee ; champ_inconnu ; motif_inconnu ;
-- correction_invalide (« appliquer aux autres lignes » hors désignation) ; ligne_introuvable ; (verrou de la fiche) ; ligne_verrouillee_etat ; puis ceux du
-- déclencheur de 074 : facture_archivee, facture_decidee_rouvrir (code et unité d'une facture décidée), correction_invalide (format).
-- « Appliquer aux autres lignes » : désignation seulement, même facture seulement ; les lignes sont choisies par lignes_semblables_liste ; un lot commun ;
-- une ligne verrouillée par son état est sautée et comptée (lignes_ignorees).
create or replace function public.corriger_ligne(p_ligne_id uuid, p_champ text, p_valeur text, p_appliquer_meme_code boolean default false,
                                                 p_motif_type text default 'erreur_de_lecture', p_qui text default null, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_par_ou text := public.par_ou_courant();
  v_champ text := lower(btrim(coalesce(p_champ, '')));
  v_valeur text := nullif(btrim(coalesce(p_valeur, '')), '');
  v_motif text := coalesce(nullif(btrim(coalesce(p_motif_type, '')), ''), 'erreur_de_lecture');
  v_facture uuid; v_lot uuid; v_autres uuid[] := '{}'::uuid[]; v_ignorees integer := 0; v_autre uuid;
  v_c public.factures_corrections%rowtype; v_a record;
begin
  if v_par_ou is null or v_par_ou not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt') then
    raise exception 'Une facture se corrige à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if not v_champ = any (public.liste_champs_ligne_facture()) then
    raise exception 'Champ inconnu' using errcode = 'P0001', detail = 'champ_inconnu';
  end if;
  if not v_motif = any (public.liste_motifs_correction()) then
    raise exception 'Type de motif inconnu' using errcode = 'P0001', detail = 'motif_inconnu';
  end if;
  if coalesce(p_appliquer_meme_code, false) and v_champ <> 'ligne_designation' then
    raise exception 'Seule la désignation s''applique aux autres lignes du même code' using errcode = 'P0001', detail = 'correction_invalide';
  end if;
  select l.facture_id into v_facture from public.lignes_facture_lues l where l.id = p_ligne_id and l.archive_le is null;
  if not found then
    raise exception 'Ligne de facture introuvable' using errcode = 'P0001', detail = 'ligne_introuvable';
  end if;
  -- Le verrou de la fiche d'abord, comme la décision ; la ligne est relue sous le verrou (un remplacement des lignes a pu passer).
  perform 1 from public.factures_identite where id = v_facture for update;
  perform 1 from public.lignes_facture_lues l where l.id = p_ligne_id and l.archive_le is null;
  if not found then
    raise exception 'Ligne de facture introuvable' using errcode = 'P0001', detail = 'ligne_introuvable';
  end if;
  if public.ligne_verrouillee_etat(p_ligne_id) and not public.ligne_champ_permis_sous_verrou(p_ligne_id, v_champ) then
    raise exception 'Cette ligne est contestée, à négocier ou son prix vient d''être accepté : tant que c''est en cours, seuls sa désignation (si elle a un code ou un article) et son taux de TVA se corrigent'
      using errcode = 'P0001', detail = 'ligne_verrouillee_etat';
  end if;
  if coalesce(p_appliquer_meme_code, false) then
    for v_autre in select s.ligne_id from public.lignes_semblables_liste(p_ligne_id) s order by s.ligne_id loop
      if public.ligne_verrouillee_etat(v_autre) then v_ignorees := v_ignorees + 1; else v_autres := v_autres || v_autre; end if;
    end loop;
    if cardinality(v_autres) > 0 then v_lot := gen_random_uuid(); end if;
  end if;
  perform set_config('app.m16_porte', '1', true);
  insert into public.factures_corrections (facture_id, ligne_id, champ, valeur, genre, motif_type, lot_id)
  values (v_facture, p_ligne_id, v_champ, v_valeur, 'correction', v_motif, v_lot)
  returning * into v_c;
  -- 11 chiffres ou plus : les colonnes numeric(12,2) des vues déborderaient (la valeur est déjà un nombre : le déclencheur de 074 l'a contrôlée).
  if v_champ in ('ligne_quantite', 'ligne_prix_unitaire_ht', 'ligne_montant_ht') and v_c.valeur is not null and abs(v_c.valeur::numeric) >= 10000000000 then
    raise exception 'Nombre trop grand (10 chiffres au plus avant la virgule)' using errcode = 'P0001', detail = 'correction_invalide';
  end if;
  perform public.lignes_corrigees_ecrire(v_facture, p_ligne_id, v_champ, v_c.valeur, true);
  foreach v_autre in array v_autres loop
    insert into public.factures_corrections (facture_id, ligne_id, champ, valeur, genre, motif_type, lot_id)
    values (v_facture, v_autre, v_champ, v_valeur, 'correction', v_motif, v_lot);
    perform public.lignes_corrigees_ecrire(v_facture, v_autre, v_champ, v_c.valeur, true);
  end loop;
  perform set_config('app.m16_porte', '', true);
  select * into v_a from public.avertissements_correction_ligne(v_facture, array[p_ligne_id] || v_autres);
  return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_a.avertissements), 'correction_id', v_c.id, 'lot_id', v_lot, 'ligne_id', p_ligne_id,
                            'facture_id', v_facture, 'champ', v_champ, 'valeur', v_c.valeur, 'valeur_lue', v_c.valeur_lue,
                            'lignes_touchees', 1 + cardinality(v_autres), 'autres_lignes_touchees', cardinality(v_autres), 'lignes_ignorees', v_ignorees,
                            'ligne_vide', (select d.ligne_vide from public.lignes_facture_detail d where d.id = p_ligne_id),
                            'autre_facture_id', v_a.autre_facture_id);
end $$;

-- Remettre la valeur lue : une ligne « retour_lue » S'AJOUTE (rien n'est effacé). Corps de 074 pour l'en-tête ; les lignes et les lots s'ajoutent ici.
--   * p_lot_id : annule un lot ; seules les lignes dont la correction EN VIGUEUR est encore celle du lot sont touchées (une ligne recorrigée depuis reste) ;
--   * p_ligne_id + p_champ : remet la valeur lue d'un champ d'une ligne (même verrou d'état que la correction) ;
--   * sinon : un champ d'en-tête (074).
-- Réponse : comme 074, plus lignes_touchees et lot_id pour les lignes.
create or replace function public.revenir_valeur_lue(p_facture_id uuid, p_ligne_id uuid, p_champ text, p_lot_id uuid,
                                                     p_qui text default null, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_par_ou text := public.par_ou_courant();
  v_champ text := lower(btrim(coalesce(p_champ, '')));
  v_c public.factures_corrections%rowtype; v_a record; v_x record; v_lignes uuid[] := '{}'::uuid[]; v_ignorees integer := 0;
begin
  if v_par_ou is null or v_par_ou not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt') then
    raise exception 'Une facture se corrige à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;

  -- ---- Un lot, ou un champ d'une ligne
  if p_lot_id is not null or p_ligne_id is not null then
    if p_lot_id is null and not v_champ = any (public.liste_champs_ligne_facture()) then
      raise exception 'Champ inconnu' using errcode = 'P0001', detail = 'champ_inconnu';
    end if;
    perform 1 from public.factures_identite where id = p_facture_id for update;
    if not found then
      raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
    end if;
    if p_lot_id is null and public.ligne_verrouillee_etat(p_ligne_id) and not public.ligne_champ_permis_sous_verrou(p_ligne_id, v_champ) then
      raise exception 'Cette ligne est contestée, à négocier ou son prix vient d''être accepté : tant que c''est en cours, seuls sa désignation (si elle a un code ou un article) et son taux de TVA se corrigent'
        using errcode = 'P0001', detail = 'ligne_verrouillee_etat';
    end if;
    perform set_config('app.m16_porte', '1', true);
    for v_x in
      select e.ligne_id, e.champ
        from public.v_lignes_corrections_en_vigueur e
       where e.facture_id = p_facture_id
         and ((p_lot_id is not null and e.lot_id = p_lot_id and (p_ligne_id is null or e.ligne_id = p_ligne_id))
              or (p_lot_id is null and e.ligne_id = p_ligne_id and e.champ = v_champ))
       order by e.ligne_id, e.champ
    loop
      -- Annulation d'un lot : une ligne verrouillée entre-temps, dont ce champ n'est pas permis, est laissée telle quelle (comptée dans lignes_ignorees).
      if p_lot_id is not null and public.ligne_verrouillee_etat(v_x.ligne_id) and not public.ligne_champ_permis_sous_verrou(v_x.ligne_id, v_x.champ) then
        v_ignorees := v_ignorees + 1;
        continue;
      end if;
      insert into public.factures_corrections (facture_id, ligne_id, champ, valeur, genre, motif_type, lot_id)
      values (p_facture_id, v_x.ligne_id, v_x.champ, null, 'retour_lue', 'non_precise', p_lot_id)
      returning * into v_c;
      perform public.lignes_corrigees_ecrire(p_facture_id, v_x.ligne_id, v_x.champ, null, false);
      v_lignes := v_lignes || v_x.ligne_id;
    end loop;
    perform set_config('app.m16_porte', '', true);
    if cardinality(v_lignes) = 0 and v_ignorees > 0 then
      raise exception 'Les lignes de ce lot sont verrouillées (contestation ou négociation en cours)' using errcode = 'P0001', detail = 'ligne_verrouillee_etat';
    end if;
    if cardinality(v_lignes) = 0 then
      raise exception 'Il n''y a pas de correction en vigueur à annuler' using errcode = 'P0001', detail = 'rien_a_annuler';
    end if;
    select * into v_a from public.avertissements_correction_ligne(p_facture_id, v_lignes);
    return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_a.avertissements), 'correction_id', v_c.id, 'lot_id', p_lot_id,
                              'ligne_id', case when p_lot_id is null then p_ligne_id end, 'champ', case when p_lot_id is null then v_champ else v_c.champ end,
                              'valeur', null, 'valeur_lue', case when p_lot_id is null then v_c.valeur_lue end,
                              'lignes_touchees', cardinality(v_lignes), 'lignes_ignorees', v_ignorees, 'autre_facture_id', v_a.autre_facture_id);
  end if;

  -- ---- Un champ d'en-tête (074, mot pour mot)
  if v_champ = 'siret' then v_champ := 'siren'; end if;
  if not v_champ = any (public.liste_champs_entete_facture()) then
    raise exception 'Champ inconnu' using errcode = 'P0001', detail = 'champ_inconnu';
  end if;
  if v_champ in ('numero', 'siren') and v_par_ou <> 'ecran' then
    raise exception 'Le numéro, le SIREN et le SIRET d''une facture se corrigent à l''écran seulement' using errcode = 'P0001', detail = 'champ_ecran_seulement';
  end if;
  perform 1 from public.factures_identite where id = p_facture_id for update;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if not exists (select 1 from public.corrections_entete_en_vigueur(p_facture_id) e where e.champ = v_champ) then
    raise exception 'Ce champ n''a pas de correction en vigueur' using errcode = 'P0001', detail = 'rien_a_annuler';
  end if;
  perform set_config('app.m16_porte', '1', true);
  insert into public.factures_corrections (facture_id, champ, valeur, genre, motif_type) values (p_facture_id, v_champ, null, 'retour_lue', 'non_precise')
  returning * into v_c;
  perform set_config('app.m16_porte', '', true);
  select * into v_a from public.avertissements_correction_facture(p_facture_id, null, null);
  return jsonb_build_object('ok', true, 'avertissements', to_jsonb(v_a.avertissements), 'correction_id', v_c.id, 'champ', v_champ,
                            'valeur', null, 'valeur_lue', v_c.valeur_lue, 'autre_facture_id', v_a.autre_facture_id);
end $$;

-- Le repère lu par le serveur : « cette base sait corriger les lignes d'une facture » (et pas encore en ajouter : migration suivante).
create or replace function public.correction_facture_lignes() returns boolean language sql immutable parallel safe as $$ select true $$;

-- ------------------------------------------------------------------ 6. Droits (posés un par un : 007 redonne « exécuter » à robot_reflets et à indicateurs à chaque rejeu)
revoke all on public.lignes_facture_corrigees from public, porte, robot_reflets, indicateurs;
grant select, insert, update on public.lignes_facture_corrigees to porte;                 -- écrite par les fonctions (droits de l'appelant) ; le cadenas refuse le reste
grant select on public.lignes_facture_corrigees to robot_reflets, indicateurs, robot_lecture;
revoke all on public.lignes_facture_detail, public.v_lignes_corrections_en_vigueur from public, porte, robot_reflets, indicateurs;
grant select on public.lignes_facture_detail, public.v_lignes_corrections_en_vigueur to porte, robot_reflets, indicateurs;
grant select on public.lignes_facture_detail to robot_lecture;                            -- lignes_facture (lue par le rôle de lecture, 058) passe par cette vue
do $$
declare f text;
begin
  -- Écritures et aides d'écriture : la personne (rôle porte) seulement. Jamais un robot, jamais les indicateurs.
  foreach f in array array['corriger_ligne(uuid, text, text, boolean, text, text, uuid)', 'revenir_valeur_lue(uuid, uuid, text, uuid, text, uuid)',
                           'lignes_corrigees_ecrire(uuid, uuid, text, text, boolean)', 'lignes_semblables(uuid)', 'lignes_semblables_liste(uuid)',
                           'ligne_verrouillee_etat(uuid)', 'lignes_origines_suivi(uuid)', 'ligne_dans_un_suivi(uuid, boolean)', 'ligne_champ_permis_sous_verrou(uuid, text)', 'avertissements_correction_ligne(uuid, uuid[])', 'correction_facture_lignes()'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
  -- La liste des champs et les deux cadenas (un déclencheur se lance sans le droit « exécuter » de celui qui écrit) : comme les autres fonctions de 007.
  foreach f in array array['liste_champs_ligne_facture()', 'lignes_lues_corrigees_garde()', 'lignes_facture_corrigees_garde()'] loop
    execute format('revoke all on function public.%s from public, robot_lecture', f);
    execute format('grant execute on function public.%s to porte, robot_reflets, indicateurs', f);
  end loop;
  -- La règle « ligne vide » est dans les vues lignes_facture et factures : chaque rôle qui les lit doit pouvoir la lancer (elle ne lit rien).
  revoke all on function public.ligne_facture_est_vide(text, numeric, numeric) from public, robot_courrier;
  grant execute on function public.ligne_facture_est_vide(text, numeric, numeric) to porte, robot_reflets, indicateurs, robot_lecture;
  revoke all on function public.designation_est_vide(text) from public, robot_courrier;
  grant execute on function public.designation_est_vide(text) to porte, robot_reflets, indicateurs, robot_lecture;
end $$;

-- ------------------------------------------------------------------ 7. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('lignes_facture_corrigees', 'source', null, null, false,
   'La valeur courante des champs d''une ligne de facture corrigés par une personne (la valeur lue reste dans les lignes lues ; chaque correction est aussi une ligne de l''historique des corrections). Un champ remis à la valeur lue sort de la liste des champs corrigés.',
   'Une ligne d''état au plus par ligne de facture (index unique) ; elle ne s''écrit que par les fonctions de correction.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_socle('lignes_facture_corrigees');
select public.poser_liste_tables_journal();
select public.poser_par_ou('lignes_facture_corrigees');
select public.poser_id_fige('lignes_facture_corrigees');

select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Une ligne de facture se corrige avec le crayon de la fiche de la facture.'
 where objet = 'lignes_facture_corrigees';
create or replace function pg_temp.cas_075(p_champ text, p_categorie text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values ('lignes_facture_corrigees', p_champ, p_categorie, 'non', 'Cette valeur se corrige avec le crayon de la fiche de la facture (la valeur lue reste gardée).', true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;
select pg_temp.cas_075(c, case when c in ('quantite', 'prix_unitaire_ht', 'remise_pct', 'montant_ht', 'taux_tva') then 'comptable' else 'saisi' end)
  from unnest(array['ligne_id', 'facture_id', 'ajoutee_a_la_main', 'reference_fournisseur', 'designation', 'quantite', 'unite', 'prix_unitaire_ht', 'remise_pct',
                    'montant_ht', 'taux_tva', 'champs_corriges', 'archive_le']) c;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
