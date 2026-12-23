-- 137 : LES CARNETS DU COÛT DES HAUSSES (machine à calculer les hausses, PR 1 : base seule, sans écran, sans porte nouvelle, sans outil d'assistant).
-- Pour chaque article de fournisseur, la base RANGE le calcul « quantité × (prix payé − prix de référence) » dans des CARNETS :
--   - un carnet permanent (« annuel ») par 1er janvier : il ne se ferme jamais, il n'est jamais archivé ; prix de référence = le prix en vigueur à cette date ;
--   - un carnet par négociation réglée (« negociation ») : date et prix de référence choisis par une personne ; arrêté au jour du premier résultat noté.
-- Exemple à 100 € : prix de référence 100 €, 10 unités achetées à 104 € : 10 × (104 − 100) = 40 €. Une baisse donne une ligne négative, déduite du total.
-- Les carnets sont refaits tout seuls à chaque changement d'une facture (déclencheurs), et les écrans (PR suivantes) ne feront que les lire.
-- LA RÈGLE « QUEL ACHAT COMPTE » est celle de la vue v_td_prix_lignes (045). Pour la vitesse (mesure : point 4.1), carnets_achats_article en RECOPIE les cinq
-- conditions (lecture de repli, calcul compliqué annoncé C3) ; un test (CH-23 bis) et la vue de contrôle, qui lit v_td_prix_lignes, gardent les deux d'accord.
-- RIEN DE VISIBLE NE CHANGE : aucune vue existante n'est réécrite, aucune fonction existante n'est redéfinie, aucune ligne existante n'est modifiée.
-- PLAN : PAS ENCORE INSTALLÉE.
--
-- Ce que fait ce fichier :
--   1. Trois tables : carnets_hausses (une ligne par carnet), carnets_hausses_lignes (une ligne par achat et par carnet), toutes deux des RÉSULTATS CALCULÉS sans
--      journal automatique (exception NOMMÉE, test 01 : la source journalisée est ailleurs, les factures et negociations_references) ; negociations_references
--      (SOURCE, journalisée, en ajout seul : la date, le prix tapé et la facture choisis par une personne pour une négociation).
--   2. Les cadenas : les deux tables calculées ne s'écrivent que par la fonction de rangement (detail carnet_hors_fonction, propriétaire compris) ;
--      negociations_references ne s'écrit que par regler_reference_negociation (detail reference_par_fonction).
--   3. Les règles tranchées par le propriétaire le 21/12/2026, chacune À UN SEUL ENDROIT nommé (point 3) : T1 carnets_montant_ligne, T2 carnets_date_arret,
--      T3 carnets_premiere_annee, T4 carnets_etat_tout_hors_unite, T5 carnets_suggestion_negociation, T6 carnets_prix_facture, T7 carnets_archiver_negociation.
--   4. Le calcul : carnets_achats_article (lecture des achats d'un article), carnets_calculer (un carnet), refaire_carnets_article (tous les carnets d'un article,
--      verrou consultatif d'abord ; rend inchange ou refait ; rien n'a changé : rien n'est écrit), carnets_refaire_tout (petites bases, tests),
--      la procédure carnets_reprendre (reprise de l'historique PAR LOTS, validés un à un), carnets_passage_du_jour (réparation rejouable).
--   5. regler_reference_negociation : le seul moyen d'ouvrir ou de régler le carnet d'une négociation (aucune porte ne l'appelle dans cette PR).
--   6. Les déclencheurs APRÈS, PAR INSTRUCTION (tables de transition), un par table et par événement (liste au point 6). AUCUN sur factures_scans.
--   7. Cinq vues (security_invoker) : v_carnets_hausses, v_carnets_hausses_fournisseurs, v_carnets_hausses_mois, v_carnets_negociations, et la vue de CONTRÔLE
--      v_carnets_hausses_ecarts (VIDE = tout est juste ; jamais lue par un écran).
--   8. Les droits, le registre, le mode d'emploi.
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (a) MIGRATIONS DEMANDÉES (refus clair sinon) : 036, 045, 048, 052, 060, 063, 074, 075, 110, 113, 114, 121, 128. Elle ne dépend ni de 135 ni de 136.
--   (b) ORDRE D'INSTALLATION sur une vraie base (geste de la session principale, hors PR) : sauvegarde ; 137 (une transaction, lock_timeout court) ;
--       PUIS, À PART, la reprise par lots (scripts/137-reprise.sql : « call public.carnets_reprendre() », HORS de toute transaction ouverte) ;
--       contrôle : select count(*) from public.v_carnets_hausses_ecarts = 0 dans chaque espace ; comptages avant / après identiques.
--       LA REPRISE N'EST PAS DANS CETTE MIGRATION : la migration tient le verrou du journal (plus bas) jusqu'à sa fin ; une reprise faite ici bloquerait toutes
--       les écritures de l'application, et tiendrait un verrou consultatif par article jusqu'au bout (risque « out of shared memory » sur une grosse base).
--       Entre la migration et la fin de la reprise, les carnets naissent au fil des événements : la vue de contrôle n'est vide qu'après la reprise.
--   (c) REJEUX : rejouable (le second passage n'écrit aucune ligne de carnet). Après un rejeu de 007, REJOUER 137 : 007 redonne « exécuter » à n8n et aux
--       indicateurs sur toutes les fonctions (regler_reference_negociation refuse elle-même les voies de robot, mais les droits doivent être reposés).
--   (d) UNE ERREUR DE CALCUL REMONTE (modèle 108) : l'écriture qui l'a déclenchée est annulée avec elle (errcode P0001, detail carnet_non_refait, message de la
--       cause), sauf un interblocage, une annulation ou un délai dépassé, rendus tels quels pour que l'appelant recommence.
--   (e) LIMITES CONNUES :
--       - Entrées et sorties d'achats NON couvertes par un déclencheur : changement du SIREN d'un fournisseur, agence rattachée à un autre fournisseur
--         (v_factures_test et v_td_factures en dépendent). La vue de contrôle les montre, carnets_passage_du_jour() les répare.
--       - Sous un rôle de ROBOT (n8n, lecture IA, indicateurs, courrier), AUCUN déclencheur ne refait rien (les robots n'ont AUCUN droit sur les carnets,
--         décision du brief, et leur écriture ne doit jamais échouer à cause des carnets). Les robots n'écrivent que des factures « à valider », qui ne comptent
--         dans aucun carnet ; mais un fournisseur renommé « TEST… » par n8n, ou une facture acceptée par n8n dans une base où l'ancienne voie des décisions est
--         encore ouverte (023), laisse les carnets en l'état jusqu'au passage du jour ; la vue de contrôle le montre.
--       - Interblocages : dans une instruction, les verrous sont pris dans l'ordre des identifiants ; mais une transaction à plusieurs instructions les prend dans
--         l'ordre de ses gestes : deux acceptations en même temps chez le même fournisseur, avec des lignes qui changent d'article, peuvent se bloquer.
--         PostgreSQL le détecte, une des deux échoue et recommence. Le verrou des carnets est toujours pris en DERNIER.
--       - annuler_rejet_facture (113) avale toute erreur dans son bloc « exception when others » et rend { retour: 'a_traiter', raison: <detail> } : une panne des
--         carnets à cet endroit laisse la facture « à traiter » avec raison = carnet_non_refait (interblocage, annulation et délai dépassé rendus tels quels).
--       - Passage du jour : tant qu'il n'est pas appelé chaque jour (PR 2), (1) une facture datée dans le futur n'entre dans les carnets qu'au prochain événement
--         sur son article ; (2) le carnet du 1er janvier d'une nouvelle année n'existe pour un article qu'après un événement sur lui.
--       - Un fournisseur passé « essai » ou renommé « TEST… » refait TOUS ses articles dans la même transaction (geste rare ; mesuré : scripts/137-volume.sql) ;
--         pour un gros fournisseur, il peut dépasser le délai de la porte.
--       - Les lignes de carnet archivées s'accumulent (règle 6 : rien ne s'efface).
--   (f) Aucune fonction « security definer ». Aucun droit neuf pour les robots (le test 60 ne change pas).
-- Retour arrière : scripts/137-revenir.sql (les tables et leurs lignes restent ; rejouer 137 puis la reprise répare).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_factures_test') is null then raise exception '137 demande la migration 036 (factures de test)'; end if;
  if to_regclass('public.v_td_prix_lignes') is null or pg_get_viewdef('public.v_td_prix_lignes'::regclass) !~* 'offset 0' then
    raise exception '137 demande la migration 045 (v_td_prix_lignes rapide)';
  end if;
  if to_regclass('public.resultats_decisions') is null then raise exception '137 demande la migration 048 (résultats des négociations)'; end if;
  if not exists (select 1 from pg_attribute where attrelid = to_regclass('public.decisions_hausses') and attname = 'facture_origine_id' and not attisdropped) then
    raise exception '137 demande la migration 052 (à négocier)';
  end if;
  if to_regprocedure('public.decider_hausse(uuid, text, date, numeric, text, uuid)') is null then raise exception '137 demande la migration 060 (decider_hausse)'; end if;
  if to_regprocedure('public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid, numeric)') is null then
    raise exception '137 demande la migration 063 (noter_resultat_decision)';
  end if;
  if to_regprocedure('public.corrections_entete_dernieres(uuid)') is null then raise exception '137 demande la migration 074 (correction de l''en-tête)'; end if;
  if to_regclass('public.lignes_facture_corrigees') is null then raise exception '137 demande la migration 075 (correction des lignes)'; end if;
  if to_regprocedure('public.modifier_fournisseur(uuid, jsonb, text, uuid)') is null then raise exception '137 demande la migration 110 (modifier_fournisseur)'; end if;
  if to_regclass('public.factures_rejets') is null then raise exception '137 demande la migration 113 (rejet des factures)'; end if;
  if to_regprocedure('public.rouvrir_facture(uuid, text, text, uuid)') is null then
    raise exception '137 demande la migration 114 (liens des articles à l''arrivée, rouvrir_facture)';
  end if;
  if to_regprocedure('public.facture_main_voie_permise()') is null then raise exception '137 demande la migration 121 (voies permises)'; end if;
  if to_regprocedure('public.factures_confirmer_meme(uuid, uuid)') is null then raise exception '137 demande la migration 128 (même facture)'; end if;
  if to_regprocedure('public.espaces_connus()') is null or to_regprocedure('public.preparer_espaces()') is null then
    raise exception '137 demande la migration 050 (espaces)';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas (comme 100 et 108).
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les tables
-- 1.1 Les carnets : une ligne par carnet (résultat calculé, rangé par la base).
create table if not exists public.carnets_hausses (
  id uuid primary key default gen_random_uuid(),
  article_fournisseur_id uuid not null,
  sorte text not null,
  date_depart date not null,
  decision_id uuid,
  date_arret date,
  unite_normalisee text,
  prix_reference numeric,
  origine_reference text not null default 'aucun',
  reference_ligne_id uuid,
  reference_facture_id uuid,
  reference_date date,
  etat text not null,
  total_euros numeric,
  total_quantite numeric,
  depense_ht numeric,
  dernier_prix numeric,
  date_dernier_achat date,
  pourcentage numeric(12,2),
  nb_achats integer not null default 0,
  nb_hors_unite integer not null default 0,
  refait_le timestamptz not null default clock_timestamp(),
  constraint carnets_hausses_sorte_liste check (sorte in ('annuel', 'negociation')),
  constraint carnets_hausses_origine_liste check (origine_reference in ('achat', 'premier_achat', 'tape', 'prix_convenu', 'aucun')),
  constraint carnets_hausses_etat_liste check (etat in ('calcule', 'premier_achat', 'un_seul_achat', 'aucun_achat', 'sans_prix', 'hors_unite')),
  constraint carnets_hausses_decision_coherente check ((sorte = 'annuel' and decision_id is null and date_arret is null) or (sorte = 'negociation' and decision_id is not null))
);
-- Sans journal automatique (exception nommée, test 01) : résultat calculé, refait à chaque changement ; les sources journalisées sont les factures et negociations_references.
select public.poser_socle('carnets_hausses', true, false);
select public.poser_listes_socle('carnets_hausses');
select public.poser_par_ou('carnets_hausses');
alter table public.carnets_hausses drop constraint if exists carnets_hausses_article_fk;
alter table public.carnets_hausses add constraint carnets_hausses_article_fk foreign key (espace_id, article_fournisseur_id) references public.articles_fournisseur (espace_id, id);
alter table public.carnets_hausses drop constraint if exists carnets_hausses_decision_fk;
alter table public.carnets_hausses add constraint carnets_hausses_decision_fk foreign key (espace_id, decision_id) references public.decisions_hausses (espace_id, id);
alter table public.carnets_hausses drop constraint if exists carnets_hausses_prix_ligne_fk;
alter table public.carnets_hausses add constraint carnets_hausses_prix_ligne_fk foreign key (espace_id, reference_ligne_id) references public.lignes_facture_lues (espace_id, id);
alter table public.carnets_hausses drop constraint if exists carnets_hausses_prix_facture_fk;
alter table public.carnets_hausses add constraint carnets_hausses_prix_facture_fk foreign key (espace_id, reference_facture_id) references public.factures_identite (espace_id, id);
comment on table public.carnets_hausses is 'Les carnets du coût des hausses : pour un article de fournisseur et une date de départ, le calcul « quantité × (prix payé − prix de référence) » déjà fait et rangé. Résultat calculé, refait par la base à chaque changement d''une facture ; jamais écrit par une personne.';
comment on column public.carnets_hausses.sorte is 'annuel (carnet permanent d''un 1er janvier, jamais fermé ni archivé) ou negociation (carnet d''une négociation réglée).';
comment on column public.carnets_hausses.date_depart is 'La date de référence : les achats de ce jour sont compris.';
comment on column public.carnets_hausses.decision_id is 'La négociation (decisions_hausses) : carnet de négociation seulement.';
comment on column public.carnets_hausses.date_arret is 'Carnet de négociation : jour du premier résultat noté ; les achats après ce jour n''entrent plus. À ne pas confondre avec resultats_decisions.date_fin (fin de validité du prix obtenu).';
comment on column public.carnets_hausses.unite_normalisee is 'L''unité de comparaison : celle de la facture qui donne le prix de référence.';
comment on column public.carnets_hausses.prix_reference is 'Le prix de référence, arrondi à 4 décimales pour l''affichage (le calcul des montants utilise le prix exact).';
comment on column public.carnets_hausses.origine_reference is 'D''où vient le prix : achat (dernier achat avant la date), premier_achat, tape, prix_convenu, aucun.';
comment on column public.carnets_hausses.etat is 'Ce que la case affichera : calcule, premier_achat, un_seul_achat, aucun_achat, sans_prix, hors_unite.';
comment on column public.carnets_hausses.total_euros is 'La somme des montants des lignes comptées ; vide pour les états sans calcul.';
comment on column public.carnets_hausses.depense_ht is 'La somme des montants HT des lignes comptées (sert au pourcentage pondéré d''un fournisseur).';
comment on column public.carnets_hausses.pourcentage is 'Dernier prix payé compté comparé au prix de référence, en pour cent, 2 décimales. Vide au-delà de 1 000 000 % (prix de référence minuscule).';
comment on column public.carnets_hausses.nb_hors_unite is 'Les achats écartés parce qu''ils sont facturés dans une autre unité que le prix de référence.';
comment on column public.carnets_hausses.refait_le is 'Le dernier changement réel du carnet (une passe sans changement ne le bouge pas).';
create unique index if not exists carnets_hausses_annuel_unique on public.carnets_hausses (espace_id, article_fournisseur_id, date_depart) where sorte = 'annuel' and archive_le is null;
create unique index if not exists carnets_hausses_negociation_unique on public.carnets_hausses (espace_id, decision_id) where sorte = 'negociation' and archive_le is null;
create index if not exists carnets_hausses_article_idx on public.carnets_hausses (espace_id, article_fournisseur_id, sorte, date_depart) where archive_le is null;
create index if not exists carnets_hausses_date_idx on public.carnets_hausses (espace_id, sorte, date_depart) where archive_le is null;

-- 1.2 Les lignes : une ligne par achat et par carnet (résultat calculé). Une ligne qui change est archivée, la nouvelle est ajoutée (règle 6).
create table if not exists public.carnets_hausses_lignes (
  id uuid primary key default gen_random_uuid(),
  carnet_id uuid not null,
  ligne_id uuid not null,
  facture_id uuid not null,
  date_achat date not null,
  facture_arrivee_le timestamptz,
  quantite numeric not null,
  montant_ht numeric not null,
  prix_paye numeric,
  unite_normalisee text,
  compte boolean not null,
  raison text,
  ecart_unitaire numeric,
  montant numeric,
  constraint carnets_hausses_lignes_raison_liste check ((compte and raison is null and montant is not null) or (not compte and raison = 'autre_unite' and montant is null and ecart_unitaire is null))
);
select public.poser_socle('carnets_hausses_lignes', true, false);
select public.poser_listes_socle('carnets_hausses_lignes');
select public.poser_par_ou('carnets_hausses_lignes');
alter table public.carnets_hausses_lignes drop constraint if exists carnets_hausses_lignes_carnet_fk;
alter table public.carnets_hausses_lignes add constraint carnets_hausses_lignes_carnet_fk foreign key (espace_id, carnet_id) references public.carnets_hausses (espace_id, id);
alter table public.carnets_hausses_lignes drop constraint if exists carnets_hausses_lignes_ligne_fk;
alter table public.carnets_hausses_lignes add constraint carnets_hausses_lignes_ligne_fk foreign key (espace_id, ligne_id) references public.lignes_facture_lues (espace_id, id);
alter table public.carnets_hausses_lignes drop constraint if exists carnets_hausses_lignes_facture_fk;
alter table public.carnets_hausses_lignes add constraint carnets_hausses_lignes_facture_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
comment on table public.carnets_hausses_lignes is 'Les lignes d''un carnet du coût des hausses : une ligne par achat (quantité, prix payé, écart, montant). Résultat calculé, refait par la base ; jamais écrit par une personne.';
comment on column public.carnets_hausses_lignes.facture_arrivee_le is 'L''heure d''arrivée de la facture : départage deux factures du même jour.';
comment on column public.carnets_hausses_lignes.prix_paye is 'Montant HT ÷ quantité, arrondi à 4 décimales pour l''affichage seulement.';
comment on column public.carnets_hausses_lignes.compte is 'Vrai si la ligne entre dans le total ; faux si elle est facturée dans une autre unité que le prix de référence.';
comment on column public.carnets_hausses_lignes.raison is 'Vide si la ligne compte ; autre_unite sinon.';
comment on column public.carnets_hausses_lignes.ecart_unitaire is 'Prix payé − prix de référence, arrondi à 4 décimales pour l''affichage seulement.';
comment on column public.carnets_hausses_lignes.montant is 'Montant HT − quantité × prix de référence exact, arrondi au centime (sans division).';
create unique index if not exists carnets_hausses_lignes_unique on public.carnets_hausses_lignes (espace_id, carnet_id, ligne_id) where archive_le is null;
create index if not exists carnets_hausses_lignes_facture_idx on public.carnets_hausses_lignes (espace_id, facture_id) where archive_le is null;

-- 1.3 Les réglages d'une négociation (SOURCE, saisie par une personne, journalisée, en ajout seul : un nouveau réglage archive l'ancien).
create table if not exists public.negociations_references (
  id uuid primary key default gen_random_uuid(),
  decision_id uuid not null,
  date_reference date not null,
  prix_tape numeric check (prix_tape is null or prix_tape > 0),
  origine_tape text,
  facture_id uuid,
  facture_reliee_par text,
  decide_par text not null,
  decide_par_id uuid,
  decide_le timestamptz not null default now(),
  remplace_id uuid,
  constraint negociations_references_origine_liste check ((prix_tape is null and origine_tape is null) or (prix_tape is not null and origine_tape in ('tape', 'prix_convenu'))),
  constraint negociations_references_reliee_liste check ((facture_id is null and facture_reliee_par is null) or (facture_id is not null and facture_reliee_par in ('personne', 'date')))
);
select public.poser_socle('negociations_references');
select public.poser_listes_socle('negociations_references');
select public.poser_par_ou('negociations_references');
alter table public.negociations_references drop constraint if exists negociations_references_decision_fk;
alter table public.negociations_references add constraint negociations_references_decision_fk foreign key (espace_id, decision_id) references public.decisions_hausses (espace_id, id);
alter table public.negociations_references drop constraint if exists negociations_references_facture_fk;
alter table public.negociations_references add constraint negociations_references_facture_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
alter table public.negociations_references drop constraint if exists negociations_references_remplace_fk;
alter table public.negociations_references add constraint negociations_references_remplace_fk foreign key (espace_id, remplace_id) references public.negociations_references (espace_id, id);
comment on table public.negociations_references is 'Les réglages d''une négociation choisis par une personne : la date de référence, le prix tapé (vide = le prix suit la date) et la facture reliée. Un nouveau réglage archive l''ancien ; écrit seulement par regler_reference_negociation.';
comment on column public.negociations_references.prix_tape is 'Le prix tapé à la main ; vide = le prix suit la date de référence.';
comment on column public.negociations_references.origine_tape is 'tape ou prix_convenu (vide si aucun prix n''est tapé).';
comment on column public.negociations_references.facture_reliee_par is 'personne (facture confirmée par la personne) ou date (première facture à partir de la date tapée).';
create unique index if not exists negociations_references_une_en_cours on public.negociations_references (espace_id, decision_id) where archive_le is null;

-- ------------------------------------------------------------------ 2. Les cadenas (déclencheurs « ba_ » et « ab_ » : lus après le socle)
-- 2.1 Les deux tables calculées : toute écriture hors de la fonction de rangement est refusée, propriétaire compris. Le drapeau app.carnets_rangement est posé
-- par la fonction seulement, le temps de ses écritures. Sous le drapeau :
--   carnets_hausses : insertion ; mise à jour des colonnes calculées d'un carnet EN VIGUEUR. L'identité (article, sorte, négociation) ne change jamais ; la date de
--     départ ne change que pour un carnet de négociation ; un carnet « annuel » n'est jamais archivé ; un carnet archivé est figé pour toujours.
--   carnets_hausses_lignes : insertion, ou pose du tampon d'archive sur une ligne en vigueur sans changer aucune autre colonne.
create or replace function public.carnets_hausses_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.carnets_rangement', true), '') <> '1' then
    raise exception '% : les carnets sont rangés par la base seule (jamais par une écriture directe)', tg_table_name using errcode = 'P0001', detail = 'carnet_hors_fonction';
  end if;
  if tg_op = 'UPDATE' then
    if tg_table_name = 'carnets_hausses' then
      if old.archive_le is not null
         or (new.article_fournisseur_id, new.sorte, new.decision_id) is distinct from (old.article_fournisseur_id, old.sorte, old.decision_id)
         or (old.sorte = 'annuel' and (new.date_depart is distinct from old.date_depart or new.archive_le is not null)) then
        raise exception 'carnets_hausses : l''identité d''un carnet ne change pas, un carnet permanent ne s''archive pas, un carnet archivé est figé'
          using errcode = 'P0001', detail = 'carnet_hors_fonction';
      end if;
    else
      if old.archive_le is not null or new.archive_le is null
         or (new.carnet_id, new.ligne_id, new.facture_id, new.date_achat, new.facture_arrivee_le, new.quantite, new.montant_ht, new.prix_paye, new.unite_normalisee,
             new.compte, new.raison, new.ecart_unitaire, new.montant)
            is distinct from (old.carnet_id, old.ligne_id, old.facture_id, old.date_achat, old.facture_arrivee_le, old.quantite, old.montant_ht, old.prix_paye,
             old.unite_normalisee, old.compte, old.raison, old.ecart_unitaire, old.montant) then
        raise exception 'carnets_hausses_lignes : une ligne de carnet ne se modifie pas (on l''archive et on en range une nouvelle)' using errcode = 'P0001', detail = 'carnet_hors_fonction';
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ba_carnets_hausses_garde on public.carnets_hausses;
create trigger ba_carnets_hausses_garde before insert or update on public.carnets_hausses for each row execute function public.carnets_hausses_garde();
drop trigger if exists ba_carnets_hausses_lignes_garde on public.carnets_hausses_lignes;
create trigger ba_carnets_hausses_lignes_garde before insert or update on public.carnets_hausses_lignes for each row execute function public.carnets_hausses_garde();

-- 2.2 negociations_references : seulement par regler_reference_negociation (marque app.reference_par_fonction) ; ensuite, seul l'archivage demandé par elle
-- (modèle 043 : decisions_hausses_garde). Choix du codeur : même cadenas que les autres tables sources à fonction unique des hausses.
create or replace function public.negociations_references_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_geres text[] := array['archive_le', 'archive_par', 'modifie_le', 'modifie_par', 'par_ou'];
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('app.reference_par_fonction', true), '') <> 'oui' then
      raise exception 'Le réglage d''une négociation (date, prix de référence) se fait seulement par sa fonction' using errcode = 'P0001', detail = 'reference_par_fonction';
    end if;
    new.decide_le := now();
    return new;
  end if;
  if old.archive_le is null and new.archive_le is not null
     and coalesce(current_setting('app.archivage_reference', true), '') = old.id::text
     and (to_jsonb(new) - v_geres) = (to_jsonb(old) - v_geres) then
    return new;
  end if;
  raise exception 'Le réglage d''une négociation ne se modifie pas : on en enregistre un nouveau' using errcode = 'P0001', detail = 'reference_par_fonction';
end $$;
drop trigger if exists ab_negociations_references_garde on public.negociations_references;
create trigger ab_negociations_references_garde before insert or update on public.negociations_references for each row execute function public.negociations_references_garde();

-- ------------------------------------------------------------------ 3. Les règles T1 à T7 (tranchées par le propriétaire le 21/12/2026), chacune à UN seul endroit
-- Règle T1 (tranchée le 21/12/2026) : l'avoir se calcule sur le prix EXACT (ce qui a vraiment été payé), sans division : montant HT − quantité × prix de référence
-- exact, arrondi au centime (3 unités pour 100,00 €, prix de référence 30 € : 10,00 € exactement). Pour passer au prix arrondi : arrondir p_prix_reference ici.
create or replace function public.carnets_montant_ligne(p_montant_ht numeric, p_quantite numeric, p_prix_reference numeric) returns numeric
language sql immutable parallel safe as $$ select round(p_montant_ht - p_quantite * p_prix_reference, 2) $$;

-- Règle T2 (tranchée le 21/12/2026) : le carnet d'une négociation s'arrête le jour (heure de Paris) du PREMIER résultat noté sur la décision (résultats archivés
-- compris), tant qu'un résultat est en vigueur ; une correction du résultat ne déplace pas la date. Aucun résultat en vigueur : vide.
create or replace function public.carnets_date_arret(p_decision_id uuid) returns date
language sql stable
set search_path = public, pg_temp as $$
  select case when exists (select 1 from public.resultats_decisions r where r.decision_id = p_decision_id and r.archive_le is null)
              then (select (min(r.saisi_le) at time zone 'Europe/Paris')::date from public.resultats_decisions r where r.decision_id = p_decision_id) end
$$;

-- Le plancher des carnets permanents : l'année en cours (heure de Paris) moins 10. La borne est écrite ICI seulement (pour la changer : changer le 10).
-- Un carnet permanent déjà là avant le plancher (le plancher avance chaque 1er janvier) reste refait comme les autres : le plancher n'empêche que d'en CRÉER.
create or replace function public.carnets_annee_plancher() returns integer
language sql stable parallel safe as $$ select extract(year from (now() at time zone 'Europe/Paris'))::integer - 10 $$;

-- Règle T3 (tranchée le 21/12/2026) : les carnets permanents d'un article commencent au 1er janvier de la plus petite des deux années : l'année de SON plus ancien
-- achat ; l'année d'avant l'année en cours (jamais « depuis la plus ancienne facture de l'espace »). Rend cette année.
-- COMPLÉMENT de T3 (relecture du 22/12/2026, À ANNONCER AU PROPRIÉTAIRE) : jamais avant le plancher (carnets_annee_plancher). Une facture mal datée (« 1926 » lu
-- pour « 2026 ») ne crée donc pas cent carnets permanents : aucun carnet n'est créé avant le plancher, et la vue de contrôle montre l'achat (sens date_trop_ancienne).
create or replace function public.carnets_premiere_annee(p_annee_premier_achat integer) returns integer
language sql stable parallel safe as $$
  select greatest(public.carnets_annee_plancher(), least(p_annee_premier_achat, extract(year from (now() at time zone 'Europe/Paris'))::integer - 1))
$$;

-- Le pourcentage d'un carnet : dernier prix payé comparé au prix de référence, 2 décimales. VIDE au-delà de la borne (1 000 000 % en valeur absolue, écrite ICI
-- seulement) : un prix de référence minuscule (quantité mal lue) ne doit jamais faire déborder la colonne ni empêcher d'accepter une facture.
create or replace function public.carnets_pourcentage(p_dernier_prix numeric, p_prix_reference numeric) returns numeric
language sql immutable parallel safe as $$
  select case when p_dernier_prix is not null and p_prix_reference > 0 and abs(100 * (p_dernier_prix - p_prix_reference) / p_prix_reference) <= 1000000
              then round(100 * (p_dernier_prix - p_prix_reference) / p_prix_reference, 2) end
$$;

-- Règle T4 (tranchée le 21/12/2026) : tous les achats depuis la date sont facturés dans une autre unité que le prix de référence : état « hors_unite », totaux vides
-- (bulle des écrans : « Achats facturés dans une autre unité : pas de comparaison possible. »).
create or replace function public.carnets_etat_tout_hors_unite() returns text
language sql immutable parallel safe as $$ select 'hors_unite'::text $$;

-- Règle T6 (tranchée le 21/12/2026) : une facture qui porte plusieurs lignes du même article donne UN prix : le prix moyen de cette facture, pondéré par les
-- quantités (somme des montants ÷ somme des quantités, lignes de la même unité). Sert au prix de référence ET au dernier prix. Exemple : 1 à 10 € et 3 à 12 € : 11,50 €.
create or replace function public.carnets_prix_facture(p_achats jsonb, p_facture_id uuid, p_unite text) returns numeric
language sql immutable parallel safe as $$
  select sum(a.montant_ht) / nullif(sum(a.quantite), 0)
    from jsonb_to_recordset(p_achats) a(facture_id uuid, quantite numeric, montant_ht numeric, unite text)
   where a.facture_id = p_facture_id and a.unite is not distinct from p_unite
$$;

-- Règle T5 (tranchée le 21/12/2026, CHANGÉE par le propriétaire) : quand « À négocier » part d'une facture, la SUGGESTION est : prix de référence = le dernier prix
-- PLUS BAS que le prix de la facture choisie (comportement d'avant, vue 066) ; date de référence = la date de la première facture au-dessus de ce prix.
-- Exemple : 9,01 € le 05/05, 9,30 € le 12/06, 9,30 € le 18/09 (facture choisie) : prix suggéré 9,01 €, date suggérée 12/06. C'est une suggestion : la personne
-- confirme ou change (date, prix, facture). Aucun prix plus bas avant la facture : la date suggérée est celle de la facture, sans prix suggéré.
-- Prix d'une facture = règle T6, dans l'unité de la facture choisie. Ne concerne PAS les carnets permanents (dernier prix payé avant le 1er janvier).
create or replace function public.carnets_suggestion_negociation(p_achats jsonb, p_facture_id uuid) returns jsonb
language plpgsql immutable
set search_path = public, pg_temp as $$
declare v_unite text; v_date date; v_arrivee timestamptz; v_prix numeric; v_bas record; v_dessus record;
begin
  select a.unite, a.date_achat, a.arrivee into v_unite, v_date, v_arrivee
    from jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date, arrivee timestamptz, "position" integer, unite text)
   where a.facture_id = p_facture_id order by a."position" limit 1;
  if not found then return null; end if;
  v_prix := public.carnets_prix_facture(p_achats, p_facture_id, v_unite);
  select f.* into v_bas
    from (select a.facture_id, a.date_achat, a.arrivee, sum(a.montant_ht) / nullif(sum(a.quantite), 0) as prix
            from jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date, arrivee timestamptz, quantite numeric, montant_ht numeric, unite text)
           where a.unite is not distinct from v_unite group by a.facture_id, a.date_achat, a.arrivee) f
   where (f.date_achat, f.arrivee, f.facture_id) < (v_date, v_arrivee, p_facture_id) and round(f.prix, 4) < round(v_prix, 4)
   order by f.date_achat desc, f.arrivee desc, f.facture_id desc limit 1;
  if not found then
    return jsonb_build_object('date_reference', v_date, 'prix_reference', null, 'facture_date', v_date, 'facture_prix', round(v_prix, 4));
  end if;
  select f.* into v_dessus
    from (select a.facture_id, a.date_achat, a.arrivee, sum(a.montant_ht) / nullif(sum(a.quantite), 0) as prix
            from jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date, arrivee timestamptz, quantite numeric, montant_ht numeric, unite text)
           where a.unite is not distinct from v_unite group by a.facture_id, a.date_achat, a.arrivee) f
   where (f.date_achat, f.arrivee, f.facture_id) > (v_bas.date_achat, v_bas.arrivee, v_bas.facture_id) and round(f.prix, 4) > round(v_bas.prix, 4)
   order by f.date_achat, f.arrivee, f.facture_id limit 1;
  return jsonb_build_object('date_reference', coalesce(v_dessus.date_achat, v_date), 'prix_reference', round(v_bas.prix, 4), 'reference_date', v_bas.date_achat,
                            'reference_facture_id', v_bas.facture_id, 'facture_date', v_date, 'facture_prix', round(v_prix, 4));
end $$;

-- Règle T7 (tranchée le 21/12/2026) : une négociation abandonnée (sa décision est archivée : hausse acceptée, nouvelle négociation) garde son carnet TEL QUEL,
-- rangé à part (archivé, avec ses lignes, au même instant), et plus jamais recalculé. Appelée par refaire_carnets_article seulement (drapeau déjà posé).
-- Rend le nombre de carnets archivés.
create or replace function public.carnets_archiver_negociation(p_article_fournisseur_id uuid) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare r record; v_n integer := 0; v_espace text := public.espace_courant();
begin
  for r in select c.id from public.carnets_hausses c join public.decisions_hausses d on d.id = c.decision_id and d.espace_id = c.espace_id
            where c.espace_id = v_espace and c.article_fournisseur_id = p_article_fournisseur_id and c.sorte = 'negociation' and c.archive_le is null
              and d.archive_le is not null order by c.id loop
    update public.carnets_hausses_lignes l set archive_le = now() where l.espace_id = v_espace and l.carnet_id = r.id and l.archive_le is null;
    update public.carnets_hausses c set archive_le = now() where c.id = r.id and c.espace_id = v_espace;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ------------------------------------------------------------------ 4. Le calcul
-- 4.1 LA LECTURE DES ACHATS D'UN ARTICLE (le seul endroit des carnets qui lit les achats d'UN article). On relève d'abord les factures de l'article par l'index
-- des liens (lignes_facture_article_idx, 004), puis on lit ces factures-là.
-- LECTURE DE REPLI (calcul compliqué annoncé C3, autorisé d'avance par le brief) : la méthode imposée (v_td_prix_lignes filtrée par ces factures) a été MESURÉE à
-- 176 ms pour un article de 200 achats sur le jeu de volume (scripts/137-volume.sql ; seuil : 100 ms) : le filtre sur la facture ne descend pas assez dans la vue.
-- On lit donc v_td_factures (filtrée par les factures : le filtre descend jusqu'à factures_identite) et lignes_facture (filtrée par les lignes de l'article),
-- chacune une seule fois, puis on assemble ; les CINQ conditions de
-- v_td_prix_lignes (045) sont recopiées ci-dessous et marquées. La règle « quel achat compte » existe donc à DEUX endroits : le test CH-23 bis
-- (tests/137_carnets_hausses.sql) compare les deux lectures sur tout le jeu d'essai, et la vue de contrôle (7.5), qui lit v_td_prix_lignes, montre tout écart.
-- QUI CHANGE v_td_prix_lignes CHANGE AUSSI CETTE FONCTION.
-- Rend un tableau JSON trié (date, arrivée de la facture, identifiant de la facture, position de la ligne) : ligne_id, facture_id, date_achat, arrivee, position,
-- quantite, montant_ht, unite (l'unité normalisée de la ligne). Les nombres restent exacts (numeric).
-- (Le même réglage est posé sur refaire_carnets_article, carnets_refaire_factures, le passage du jour, le réglage d'une négociation et les fonctions de
-- déclencheur : une connexion de la porte sert à beaucoup d'appels, et un plan « générique » pris au sixième appel ne connaît plus les listes d'identifiants.)
-- « plan_cache_mode = force_custom_plan » : MESURÉ sur le jeu de volume : au sixième appel d'une même session, PostgreSQL passe à un plan « générique » (qui ne
-- connaît pas la liste des factures) et la lecture d'un article de 200 achats passe de 20 ms à 2 000 ms. Le plan est donc refait à chaque appel (quelques ms).
create or replace function public.carnets_achats_article(p_article_fournisseur_id uuid) returns jsonb
language plpgsql stable
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_espace text := public.espace_courant(); v_factures uuid[]; v_lignes uuid[]; v_achats jsonb;
begin
  select coalesce(array_agg(distinct ll.facture_id), '{}'), coalesce(array_agg(ll.id), '{}') into v_factures, v_lignes
    from public.lignes_facture_articles la
    join public.lignes_facture_lues ll on ll.id = la.ligne_id and ll.espace_id = la.espace_id and ll.archive_le is null
   where la.espace_id = v_espace and la.article_fournisseur_id = p_article_fournisseur_id and la.archive_le is null;
  if cardinality(v_factures) = 0 then return '[]'::jsonb; end if;
  -- Trois petits morceaux RANGÉS (materialized) puis assemblés : sans cela, PostgreSQL relit toutes les lignes des factures de l'article pour CHAQUE facture
  -- (mesuré : 10 s pour un article acheté sur 200 factures de 30 lignes).
  with f as materialized (
    select v.facture_id, v.date_ref
      from public.v_td_factures v
     where v.facture_id = any (v_factures)
       and v.statut = 'acceptee' and v.type_document = 'facture' and not v.date_future   -- recopié de v_td_prix_lignes (045)
  ), l as materialized (
    select l0.id, l0.facture_id, l0."position", l0.quantite, l0.montant_ht, l0.unite_normalisee
      from public.lignes_facture l0
     where l0.id = any (v_lignes)
       and l0.quantite > 0 and l0.montant_ht > 0                                         -- recopié de v_td_prix_lignes (045)
       and l0.article_fournisseur_id = p_article_fournisseur_id
  ), i as materialized (
    select i0.id, i0.cree_le from public.factures_identite i0 where i0.id = any (v_factures) and i0.espace_id = v_espace
  )
  select coalesce(jsonb_agg(jsonb_build_object('ligne_id', l.id, 'facture_id', f.facture_id, 'date_achat', f.date_ref, 'arrivee', i.cree_le, 'position', l."position",
                                               'quantite', l.quantite, 'montant_ht', l.montant_ht, 'unite', l.unite_normalisee)
                            order by f.date_ref, i.cree_le, f.facture_id, l."position"), '[]'::jsonb)
    into v_achats
    from l join f on f.facture_id = l.facture_id join i on i.id = f.facture_id;
  return v_achats;
end $$;

-- 4.2 LE CALCUL D'UN CARNET (aucune écriture). Rend { entete: {…}, lignes: […] }.
--   p_prix_tape rempli (négociation) : le prix tapé, il ne suit pas la date (Q9) ; unité = celle de la facture reliée, sinon du premier achat depuis la date.
--   sinon : le prix du DERNIER JOUR D'ACHAT STRICTEMENT AVANT la date, sans limite d'âge ; plusieurs factures ce jour-là : la plus récente (arrivée, identifiant) ;
--           plusieurs lignes de l'article sur cette facture : règle T6. Unité = celle de cet achat (première ligne de la facture).
--   carnet annuel sans achat avant la date : le PREMIER achat depuis la date donne le prix (première facture dans l'ordre date, arrivée, identifiant).
--   carnet de négociation sans achat avant la date et sans prix tapé : état sans_prix, aucune ligne.
--   Lignes : les achats de date >= départ (et <= arrêt s'il y en a un) ; une ligne dans une autre unité est rangée « compte = faux, raison = autre_unite ».
--   Une unité vide est égale à une unité vide.
create or replace function public.carnets_calculer(p_achats jsonb, p_sorte text, p_date_depart date, p_date_arret date,
                                                   p_prix_tape numeric, p_origine_tape text, p_facture_reliee_id uuid) returns jsonb
language plpgsql immutable
set search_path = public, pg_temp as $$
declare
  v_prix numeric; v_origine text := 'aucun'; v_unite text; v_ref_facture uuid; v_ref_ligne uuid; v_ref_date date; v_trouve boolean := false;
  v_lignes jsonb; v_n integer; v_nc integer; v_nh integer; v_hors_ref integer; v_etat text; v_total numeric; v_q numeric; v_dep numeric;
  v_der_facture uuid; v_der_date date; v_der numeric; v_calcule boolean;
begin
  if p_prix_tape is not null then
    v_prix := p_prix_tape;
    v_origine := coalesce(p_origine_tape, 'tape');
    select a.unite, true into v_unite, v_trouve
      from jsonb_to_recordset(p_achats) a(facture_id uuid, "position" integer, unite text)
     where a.facture_id = p_facture_reliee_id order by a."position" limit 1;
    if not coalesce(v_trouve, false) then
      select a.unite into v_unite
        from jsonb_to_recordset(p_achats) a(facture_id uuid, date_achat date, arrivee timestamptz, "position" integer, unite text)
       where a.date_achat >= p_date_depart order by a.date_achat, a.arrivee, a.facture_id, a."position" limit 1;
    end if;
  else
    select a.facture_id, a.ligne_id, a.date_achat, a.unite into v_ref_facture, v_ref_ligne, v_ref_date, v_unite
      from jsonb_to_recordset(p_achats) a(ligne_id uuid, facture_id uuid, date_achat date, arrivee timestamptz, "position" integer, unite text)
     where a.date_achat < p_date_depart order by a.date_achat desc, a.arrivee desc, a.facture_id desc, a."position" limit 1;
    if found then
      v_origine := 'achat';
    elsif p_sorte = 'annuel' then
      select a.facture_id, a.ligne_id, a.date_achat, a.unite into v_ref_facture, v_ref_ligne, v_ref_date, v_unite
        from jsonb_to_recordset(p_achats) a(ligne_id uuid, facture_id uuid, date_achat date, arrivee timestamptz, "position" integer, unite text)
       where a.date_achat >= p_date_depart order by a.date_achat, a.arrivee, a.facture_id, a."position" limit 1;
      if found then v_origine := 'premier_achat'; end if;
    end if;
    if v_ref_facture is not null then
      v_prix := public.carnets_prix_facture(p_achats, v_ref_facture, v_unite);   -- règle T6
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'ligne_id', a.ligne_id, 'facture_id', a.facture_id, 'date_achat', a.date_achat, 'facture_arrivee_le', a.arrivee, 'quantite', a.quantite,
           'montant_ht', a.montant_ht, 'prix_paye', round(a.montant_ht / a.quantite, 4), 'unite_normalisee', a.unite, 'compte', c.compte,
           'raison', case when c.compte then null else 'autre_unite' end,
           'ecart_unitaire', case when c.compte then round(a.montant_ht / a.quantite - v_prix, 4) end,
           'montant', case when c.compte then public.carnets_montant_ligne(a.montant_ht, a.quantite, v_prix) end)   -- règle T1
           order by a.date_achat, a.arrivee, a.facture_id, a."position"), '[]'::jsonb)
    into v_lignes
    from jsonb_to_recordset(p_achats) a(ligne_id uuid, facture_id uuid, date_achat date, arrivee timestamptz, "position" integer, quantite numeric, montant_ht numeric, unite text)
    cross join lateral (select a.unite is not distinct from v_unite as compte) c
   where v_prix is not null and a.date_achat >= p_date_depart and (p_date_arret is null or a.date_achat <= p_date_arret);

  select count(*), count(*) filter (where l.compte), count(*) filter (where not l.compte), sum(l.montant) filter (where l.compte),
         sum(l.quantite) filter (where l.compte), sum(l.montant_ht) filter (where l.compte),
         count(*) filter (where l.compte and l.facture_id is distinct from v_ref_facture)
    into v_n, v_nc, v_nh, v_total, v_q, v_dep, v_hors_ref
    from jsonb_to_recordset(v_lignes) l(facture_id uuid, quantite numeric, montant_ht numeric, compte boolean, montant numeric);

  v_etat := case
    when v_prix is null then case when p_sorte = 'annuel' then 'aucun_achat' else 'sans_prix' end
    when v_n = 0 then 'aucun_achat'
    when v_nc = 0 then public.carnets_etat_tout_hors_unite()   -- règle T4
    when v_origine = 'premier_achat' and v_hors_ref = 0 then 'un_seul_achat'   -- on compte par FACTURE : toutes les lignes comptées sont sur la facture qui donne le prix
    when v_origine = 'premier_achat' then 'premier_achat'
    else 'calcule' end;
  v_calcule := v_etat in ('calcule', 'premier_achat');

  -- Le dernier prix payé compté : dernier jour, facture la plus récente ce jour-là, prix moyen de cette facture (règle T6).
  select l.facture_id, l.date_achat into v_der_facture, v_der_date
    from jsonb_to_recordset(v_lignes) l(facture_id uuid, date_achat date, facture_arrivee_le timestamptz, compte boolean)
   where l.compte order by l.date_achat desc, l.facture_arrivee_le desc, l.facture_id desc limit 1;
  if v_der_facture is not null then
    v_der := public.carnets_prix_facture(p_achats, v_der_facture, v_unite);
  end if;

  return jsonb_build_object(
    'entete', jsonb_build_object(
      'unite_normalisee', v_unite, 'prix_reference', round(v_prix, 4), 'origine_reference', v_origine,
      'reference_ligne_id', case when v_origine in ('achat', 'premier_achat') then v_ref_ligne end,
      'reference_facture_id', case when v_origine in ('achat', 'premier_achat') then v_ref_facture end,
      'reference_date', case when v_origine in ('achat', 'premier_achat') then v_ref_date end,
      'etat', v_etat,
      'total_euros', case when v_calcule then coalesce(v_total, 0) end,
      'total_quantite', v_q, 'depense_ht', v_dep,
      'dernier_prix', round(v_der, 4), 'date_dernier_achat', v_der_date,
      'pourcentage', case when v_calcule then public.carnets_pourcentage(v_der, v_prix) end,
      'nb_achats', v_nc, 'nb_hors_unite', v_nh),
    'lignes', v_lignes);
end $$;

-- 4.3 REFAIRE TOUS LES CARNETS D'UN ARTICLE (droits de l'appelant, jamais « security definer »). Rend inchange ou refait.
--   1. Verrou consultatif d'abord, TOUJOURS, avant toute lecture ; refus si l'espace posé n'est pas celui de l'article.
--   2. Les achats de l'article lus UNE fois (4.1).
--   3. Règle T7 : les carnets de négociation dont la décision est archivée sont archivés (avec leurs lignes) et ne sont plus refaits.
--   4. Carnets permanents : un par 1er janvier, de la première année (règle T3 et son plancher, ou l'année du plus ancien carnet déjà là) à l'année en cours (heure de Paris).
--      Un article sans aucun achat et sans carnet n'en reçoit pas ; un carnet permanent déjà là est toujours refait, jamais archivé.
--   5. Carnets de négociation : un par réglage en vigueur dont la décision est en vigueur.
--   6. Pour chaque carnet : calcul (4.2), puis écriture SEULEMENT de ce qui a changé (lignes archivées, lignes ajoutées, en-tête) ; refait_le ne bouge que s'il y a
--      un changement réel.
-- Toute erreur remonte avec detail carnet_non_refait, sauf interblocage, annulation et délai dépassé (rendus tels quels).
create or replace function public.refaire_carnets_article(p_article_fournisseur_id uuid) returns text
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_courant();
  v_achats jsonb; v_calc jsonb; v_change boolean := false; r record; e record;
  v_annee integer := extract(year from (now() at time zone 'Europe/Paris'))::integer;
  v_premier integer; v_ancien integer; v_debut integer; v_id uuid; v_maj integer; v_arch integer; v_ajout integer; v_neuf boolean;
  v_etat text; v_message text; v_detail text;
begin
  begin
    perform pg_advisory_xact_lock(hashtextextended('carnets_hausses|' || coalesce(v_espace, '') || '|' || coalesce(p_article_fournisseur_id::text, ''), 0));
    if p_article_fournisseur_id is null or v_espace is null
       or not exists (select 1 from public.articles_fournisseur a where a.id = p_article_fournisseur_id and a.espace_id = v_espace) then
      raise exception 'Carnets : l''article % n''est pas dans l''espace posé (%)', p_article_fournisseur_id, coalesce(v_espace, 'aucun') using errcode = 'P0001';
    end if;
    v_achats := public.carnets_achats_article(p_article_fournisseur_id);
    perform set_config('app.carnets_rangement', '1', true);

    if public.carnets_archiver_negociation(p_article_fournisseur_id) > 0 then v_change := true; end if;   -- règle T7

    -- Complément de T3 : un achat daté avant le plancher (date sans doute mal lue) ne fait naître aucun carnet permanent ; la vue de contrôle le montre.
    select min(extract(year from a.date_achat))::integer into v_premier from jsonb_to_recordset(v_achats) a(date_achat date)
     where extract(year from a.date_achat) >= public.carnets_annee_plancher();
    select min(extract(year from c.date_depart))::integer into v_ancien
      from public.carnets_hausses c
     where c.espace_id = v_espace and c.article_fournisseur_id = p_article_fournisseur_id and c.sorte = 'annuel' and c.archive_le is null;
    v_debut := case when v_premier is null then v_ancien else least(public.carnets_premiere_annee(v_premier), v_ancien) end;   -- règle T3 ; least ignore un vide

    for r in
      select 'annuel'::text as sorte, make_date(y, 1, 1) as date_depart, null::uuid as decision_id, null::date as date_arret,
             null::numeric as prix_tape, null::text as origine_tape, null::uuid as facture_id
        from generate_series(v_debut, v_annee) y
       where v_debut is not null
      union all
      select 'negociation', n.date_reference, n.decision_id, public.carnets_date_arret(n.decision_id), n.prix_tape, n.origine_tape, n.facture_id   -- règle T2
        from public.negociations_references n
        join public.decisions_hausses d on d.id = n.decision_id and d.espace_id = n.espace_id
       where n.espace_id = v_espace and n.archive_le is null and d.archive_le is null and d.article_fournisseur_id = p_article_fournisseur_id
       order by 1, 2, 3
    loop
      v_calc := public.carnets_calculer(v_achats, r.sorte, r.date_depart, r.date_arret, r.prix_tape, r.origine_tape, r.facture_id);
      select x.* into e from jsonb_to_record(v_calc -> 'entete') x(
        unite_normalisee text, prix_reference numeric, origine_reference text, reference_ligne_id uuid, reference_facture_id uuid, reference_date date, etat text, total_euros numeric,
        total_quantite numeric, depense_ht numeric, dernier_prix numeric, date_dernier_achat date, pourcentage numeric, nb_achats integer, nb_hors_unite integer);
      v_id := null;
      select c.id into v_id from public.carnets_hausses c
       where c.espace_id = v_espace and c.archive_le is null and c.sorte = r.sorte
         and ((r.sorte = 'annuel' and c.article_fournisseur_id = p_article_fournisseur_id and c.date_depart = r.date_depart)
              or (r.sorte = 'negociation' and c.decision_id = r.decision_id));
      v_neuf := v_id is null;
      v_maj := 0;
      if v_neuf then
        insert into public.carnets_hausses (article_fournisseur_id, sorte, date_depart, decision_id, date_arret, unite_normalisee, prix_reference, origine_reference,
                                            reference_ligne_id, reference_facture_id, reference_date, etat, total_euros, total_quantite, depense_ht, dernier_prix, date_dernier_achat,
                                            pourcentage, nb_achats, nb_hors_unite, refait_le)
        values (p_article_fournisseur_id, r.sorte, r.date_depart, r.decision_id, r.date_arret, e.unite_normalisee, e.prix_reference, e.origine_reference,
                e.reference_ligne_id, e.reference_facture_id, e.reference_date, e.etat, e.total_euros, e.total_quantite, e.depense_ht, e.dernier_prix, e.date_dernier_achat,
                e.pourcentage, e.nb_achats, e.nb_hors_unite, clock_timestamp())
        returning id into v_id;
      else
        update public.carnets_hausses c
           set date_depart = r.date_depart, date_arret = r.date_arret, unite_normalisee = e.unite_normalisee, prix_reference = e.prix_reference,
               origine_reference = e.origine_reference, reference_ligne_id = e.reference_ligne_id, reference_facture_id = e.reference_facture_id, reference_date = e.reference_date, etat = e.etat,
               total_euros = e.total_euros, total_quantite = e.total_quantite, depense_ht = e.depense_ht, dernier_prix = e.dernier_prix,
               date_dernier_achat = e.date_dernier_achat, pourcentage = e.pourcentage, nb_achats = e.nb_achats, nb_hors_unite = e.nb_hors_unite,
               refait_le = clock_timestamp()
         where c.id = v_id and c.espace_id = v_espace
           and (c.date_depart, c.date_arret, c.unite_normalisee, c.prix_reference, c.origine_reference, c.reference_ligne_id, c.reference_facture_id, c.reference_date, c.etat,
                c.total_euros, c.total_quantite, c.depense_ht, c.dernier_prix, c.date_dernier_achat, c.pourcentage, c.nb_achats, c.nb_hors_unite)
               is distinct from
               (r.date_depart, r.date_arret, e.unite_normalisee, e.prix_reference, e.origine_reference, e.reference_ligne_id, e.reference_facture_id, e.reference_date, e.etat,
                e.total_euros, e.total_quantite, e.depense_ht, e.dernier_prix, e.date_dernier_achat, e.pourcentage::numeric(12,2), e.nb_achats, e.nb_hors_unite);
        get diagnostics v_maj = row_count;
      end if;
      -- Les lignes : on archive d'abord celles qui ne sont plus dans le calcul, on ajoute ensuite celles qui manquent (cet ordre respecte l'index unique).
      update public.carnets_hausses_lignes l set archive_le = now()
       where l.espace_id = v_espace and l.carnet_id = v_id and l.archive_le is null
         and not exists (select 1 from jsonb_to_recordset(v_calc -> 'lignes') x(ligne_id uuid, facture_id uuid, date_achat date, facture_arrivee_le timestamptz,
                                  quantite numeric, montant_ht numeric, prix_paye numeric, unite_normalisee text, compte boolean, raison text, ecart_unitaire numeric, montant numeric)
                          where x.ligne_id = l.ligne_id
                            and (x.facture_id, x.date_achat, x.facture_arrivee_le, x.quantite, x.montant_ht, x.prix_paye, x.unite_normalisee, x.compte, x.raison, x.ecart_unitaire, x.montant)
                                is not distinct from
                                (l.facture_id, l.date_achat, l.facture_arrivee_le, l.quantite, l.montant_ht, l.prix_paye, l.unite_normalisee, l.compte, l.raison, l.ecart_unitaire, l.montant));
      get diagnostics v_arch = row_count;
      insert into public.carnets_hausses_lignes (carnet_id, ligne_id, facture_id, date_achat, facture_arrivee_le, quantite, montant_ht, prix_paye, unite_normalisee,
                                                 compte, raison, ecart_unitaire, montant)
      select v_id, x.ligne_id, x.facture_id, x.date_achat, x.facture_arrivee_le, x.quantite, x.montant_ht, x.prix_paye, x.unite_normalisee, x.compte, x.raison,
             x.ecart_unitaire, x.montant
        from jsonb_to_recordset(v_calc -> 'lignes') x(ligne_id uuid, facture_id uuid, date_achat date, facture_arrivee_le timestamptz,
               quantite numeric, montant_ht numeric, prix_paye numeric, unite_normalisee text, compte boolean, raison text, ecart_unitaire numeric, montant numeric)
       where not exists (select 1 from public.carnets_hausses_lignes l
                          where l.espace_id = v_espace and l.carnet_id = v_id and l.archive_le is null and l.ligne_id = x.ligne_id);
      get diagnostics v_ajout = row_count;
      if v_arch + v_ajout > 0 and v_maj = 0 and not v_neuf then
        update public.carnets_hausses c set refait_le = clock_timestamp() where c.id = v_id and c.espace_id = v_espace;
      end if;
      if v_neuf or v_maj > 0 or v_arch + v_ajout > 0 then v_change := true; end if;
    end loop;
    perform set_config('app.carnets_rangement', '', true);
    return case when v_change then 'refait' else 'inchange' end;
  exception when others then
    perform set_config('app.carnets_rangement', '', true);
    get stacked diagnostics v_etat = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail;
    -- Interblocage, sérialisation, verrou non obtenu, annulation, délai dépassé : rendus tels quels (l'appelant recommence).
    if v_etat like '40%' or v_etat in ('55P03', '57014') or v_detail = 'carnet_non_refait' then
      raise;
    end if;
    raise exception 'Les carnets du coût des hausses n''ont pas pu être refaits (%) : l''écriture est annulée', v_message
      using errcode = 'P0001', detail = 'carnet_non_refait', hint = 'cause : ' || v_etat || ' ; article ' || coalesce(p_article_fournisseur_id::text, '?');
  end;
end $$;

-- 4.4 Tous les articles achetés de l'espace posé, en UNE transaction (tests, petites bases). Propriétaire seul. Refuse au-delà de 2 000 articles : la reprise par
-- lots (4.5) est faite pour cela. Rend le nombre d'articles refaits.
create or replace function public.carnets_refaire_tout() returns integer
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_a uuid; v_n integer := 0; v_ids uuid[]; v_espace text := public.espace_obligatoire();
begin
  select coalesce(array_agg(s.x order by s.x), '{}') into v_ids
    from (select distinct v.article_fournisseur_id as x from public.v_td_prix_lignes v where v.article_fournisseur_id is not null) s;
  if cardinality(v_ids) > 2000 then
    raise exception 'Carnets : % articles dans l''espace %, utilise la reprise par lots (call public.carnets_reprendre())', cardinality(v_ids), v_espace
      using errcode = 'P0001', detail = 'trop_d_articles';
  end if;
  foreach v_a in array v_ids loop
    if public.refaire_carnets_article(v_a) = 'refait' then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;

-- 4.5 LA REPRISE DE L'HISTORIQUE, PAR LOTS (procédure : elle VALIDE après chaque lot). Propriétaire seul. À lancer HORS de toute transaction ouverte :
--   call public.carnets_reprendre();        -- lots de 200 articles
-- Pour chaque espace connu : les articles qui ont au moins un achat (v_td_prix_lignes), dans l'ordre des identifiants, refaits par lots ; au plus p_lot verrous
-- consultatifs à la fois. Rejouable : un article déjà juste rend « inchange » et rien n'est écrit. Elle ne crée AUCUN carnet de négociation (Q10 : les négociations
-- ouvertes avant la machine restent sans carnet). Rend le nombre d'articles refaits (p_refaits) et écrit un avis par lot.
-- Pas de « set search_path » ici : PostgreSQL interdit de valider dans une procédure qui porte un réglage ; tous les noms sont écrits avec leur schéma.
create or replace procedure public.carnets_reprendre(p_lot integer default 200, inout p_refaits integer default 0)
language plpgsql as $$
declare
  v_espaces text[]; v_e text; v_ids uuid[]; v_i integer; v_j integer; v_n integer; v_lot integer := greatest(coalesce(p_lot, 200), 1);
  v_qui text := coalesce(nullif(btrim(coalesce(current_setting('app.utilisateur', true), '')), ''), 'migration');
begin
  p_refaits := 0;
  v_espaces := public.espaces_connus();
  commit;   -- espaces_connus() touche un instant le journal (050) : on relâche tout de suite
  foreach v_e in array v_espaces loop
    perform set_config('app.espace_id', v_e, true);
    perform set_config('app.utilisateur', v_qui, true);
    select coalesce(array_agg(s.x order by s.x), '{}') into v_ids
      from (select distinct v.article_fournisseur_id as x from public.v_td_prix_lignes v where v.article_fournisseur_id is not null) s;
    commit;
    v_i := 1;
    while v_i <= cardinality(v_ids) loop
      -- L'espace et la personne sont perdus à chaque validation : on les repose.
      perform set_config('app.espace_id', v_e, true);
      perform set_config('app.utilisateur', v_qui, true);
      v_n := 0;
      for v_j in v_i .. least(v_i + v_lot - 1, cardinality(v_ids)) loop
        if public.refaire_carnets_article(v_ids[v_j]) = 'refait' then v_n := v_n + 1; end if;
      end loop;
      commit;
      p_refaits := p_refaits + v_n;
      raise notice '137 reprise : espace %, articles % à % sur %, % refait(s)', v_e, v_i, least(v_i + v_lot - 1, cardinality(v_ids)), cardinality(v_ids), v_n;
      v_i := v_i + v_lot;
    end loop;
  end loop;
end $$;

-- 4.6 LE PASSAGE DU JOUR (rejouable ; à brancher par la PR 2). Refait, dans l'espace posé, au plus p_lot articles parmi : ceux que la vue de contrôle montre, et ceux
-- qui ont des carnets permanents mais pas celui de l'année en cours. Ne dépend pas du jour du dernier passage : un passage sauté ne fait rien rater.
-- Rend { traites, refaits, restants } : l'appelant recommence tant que « restants » n'est pas zéro et que « refaits » ne l'est pas non plus. Tout est à jour : rien n'est écrit.
create or replace function public.carnets_passage_du_jour(p_lot integer default 200) returns jsonb
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_obligatoire(); v_ids uuid[]; v_a uuid; v_n integer := 0; v_t integer := 0; v_lot integer := greatest(coalesce(p_lot, 200), 1);
  v_janvier date := make_date(extract(year from (now() at time zone 'Europe/Paris'))::integer, 1, 1);
begin
  select coalesce(array_agg(s.x order by s.x), '{}') into v_ids
    from (select e.article_fournisseur_id as x from public.v_carnets_hausses_ecarts e where e.article_fournisseur_id is not null and e.sens <> 'date_trop_ancienne'
          union
          select c.article_fournisseur_id from public.carnets_hausses c
           where c.espace_id = v_espace and c.sorte = 'annuel' and c.archive_le is null
           group by c.article_fournisseur_id having max(c.date_depart) < v_janvier) s;
  foreach v_a in array v_ids[1:v_lot] loop
    v_t := v_t + 1;
    if public.refaire_carnets_article(v_a) = 'refait' then v_n := v_n + 1; end if;
  end loop;
  return jsonb_build_object('traites', v_t, 'refaits', v_n, 'restants', greatest(cardinality(v_ids) - v_lot, 0));
end $$;

-- ------------------------------------------------------------------ 5. Régler la référence d'une négociation (le seul moyen d'ouvrir ou de régler son carnet)
-- regler_reference_negociation(décision, facture confirmée, date, prix tapé, origine du prix tapé, qui, identifiant de qui). Aucune porte ne l'appelle dans cette PR.
--   Voies de robot refusées par la fonction elle-même (voie_refusee) ; une personne obligatoire (qui_obligatoire) ; prix tapé > 0 ou vide (prix_invalide) ;
--   décision « à négocier » en vigueur de cet espace (decision_introuvable).
--   FACTURE CONFIRMÉE (p_facture_id) : acceptée, de cet espace, portant une ligne de l'article (facture_sans_cet_article) : c'est ELLE qui est reliée
--     (facture_reliee_par = personne), même s'il y en a une autre le même jour. Sans date : la date SUGGÉRÉE (règle T5 : la première facture au-dessus du dernier prix
--     plus bas). Avec une date : celle de la personne ; une date APRÈS celle de la facture confirmée est refusée (date_facture_differente : la facture ne serait pas
--     dans le carnet).
--   SANS FACTURE (la personne a tapé une date) : la base relie la première facture acceptée de l'article à partir de la date (facture_reliee_par = date) et le dit.
--   Aucun achat de l'article à partir de la date : refus aucun_achat_depuis. Aucun achat avant la date et pas de prix tapé : le réglage est enregistré, le carnet
--   prend l'état sans_prix. Une négociation qui a déjà un résultat se règle encore (l'humain a le dernier mot) : le carnet reste arrêté à sa date d'arrêt.
--   Verrous, dans cet ordre : celui de decider_hausse (« hausse:<espace>:<article> », 060), puis celui des carnets.
-- Rend { carnet_id, date_reference, facture_id, facture_reliee_par, prix_reference, origine_reference, total_euros, etat }.
create or replace function public.regler_reference_negociation(p_decision_id uuid, p_facture_id uuid, p_date_reference date, p_prix_tape numeric,
                                                               p_origine_tape text, p_qui text, p_qui_id uuid default null) returns jsonb
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_obligatoire(); v_d public.decisions_hausses%rowtype; v_achats jsonb; v_date date; v_facture uuid; v_par text;
  v_date_facture date; v_origine text; v_avant public.negociations_references%rowtype; v_trouve boolean; v_id uuid; v_c public.carnets_hausses%rowtype;
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Ce réglage se fait à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if char_length(btrim(coalesce(p_qui, ''))) = 0 or not public.est_personne_valide(btrim(p_qui)) then
    raise exception 'Réglage d''une négociation : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_prix_tape is not null and p_prix_tape <= 0 then
    raise exception 'Le prix de référence tapé doit être plus grand que 0' using errcode = 'P0001', detail = 'prix_invalide';
  end if;
  v_origine := case when p_prix_tape is null then null else coalesce(nullif(btrim(p_origine_tape), ''), 'tape') end;
  if v_origine is not null and v_origine not in ('tape', 'prix_convenu') then
    raise exception 'Origine du prix inconnue (tape ou prix_convenu)' using errcode = 'P0001', detail = 'origine_invalide';
  end if;
  select d.* into v_d from public.decisions_hausses d
   where d.id = p_decision_id and d.espace_id = v_espace and d.decision = 'a_negocier' and d.archive_le is null;
  if not found then
    raise exception 'Négociation introuvable (ou déjà remplacée)' using errcode = 'P0001', detail = 'decision_introuvable';
  end if;
  -- Même verrou que decider_hausse (060), pris AVANT celui des carnets.
  perform pg_advisory_xact_lock(hashtextextended('hausse:' || v_espace || ':' || v_d.article_fournisseur_id::text, 0));
  perform 1 from public.decisions_hausses d where d.id = p_decision_id and d.espace_id = v_espace and d.archive_le is null;
  if not found then
    raise exception 'Négociation introuvable (ou déjà remplacée)' using errcode = 'P0001', detail = 'decision_introuvable';
  end if;
  v_achats := public.carnets_achats_article(v_d.article_fournisseur_id);
  if p_facture_id is not null then
    select a.date_achat into v_date_facture from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date) where a.facture_id = p_facture_id limit 1;
    if not found then
      raise exception 'Cette facture n''est pas une facture acceptée qui porte cet article' using errcode = 'P0001', detail = 'facture_sans_cet_article';
    end if;
    if p_date_reference is not null and p_date_reference > v_date_facture then
      raise exception 'La date de référence est après la facture confirmée (%)', v_date_facture using errcode = 'P0001', detail = 'date_facture_differente';
    end if;
    -- Règle T5 : sans date donnée, la date suggérée.
    v_date := coalesce(p_date_reference, (public.carnets_suggestion_negociation(v_achats, p_facture_id) ->> 'date_reference')::date, v_date_facture);
    v_facture := p_facture_id;
    v_par := 'personne';
  else
    if p_date_reference is null then
      raise exception 'Une date de référence ou une facture est obligatoire' using errcode = 'P0001', detail = 'date_obligatoire';
    end if;
    v_date := p_date_reference;
    select a.facture_id into v_facture from jsonb_to_recordset(v_achats) a(facture_id uuid, date_achat date, arrivee timestamptz)
     where a.date_achat >= v_date order by a.date_achat, a.arrivee, a.facture_id limit 1;
    if not found then
      raise exception 'Aucun achat de cet article depuis le %', to_char(v_date, 'DD/MM/YY') using errcode = 'P0001', detail = 'aucun_achat_depuis';
    end if;
    v_par := 'date';
  end if;

  select n.* into v_avant from public.negociations_references n where n.decision_id = p_decision_id and n.espace_id = v_espace and n.archive_le is null for update;
  v_trouve := found;
  if v_trouve then
    perform set_config('app.archivage_reference', v_avant.id::text, true);
    update public.negociations_references set archive_le = now() where id = v_avant.id;
    perform set_config('app.archivage_reference', '', true);
  end if;
  perform set_config('app.reference_par_fonction', 'oui', true);
  insert into public.negociations_references (decision_id, date_reference, prix_tape, origine_tape, facture_id, facture_reliee_par, decide_par, decide_par_id, remplace_id)
  values (p_decision_id, v_date, p_prix_tape, v_origine, v_facture, v_par, btrim(p_qui), p_qui_id, case when v_trouve then v_avant.id end)
  returning id into v_id;
  perform set_config('app.reference_par_fonction', '', true);

  perform public.refaire_carnets_article(v_d.article_fournisseur_id);
  select c.* into v_c from public.carnets_hausses c where c.espace_id = v_espace and c.sorte = 'negociation' and c.decision_id = p_decision_id and c.archive_le is null;
  return jsonb_build_object('carnet_id', v_c.id, 'date_reference', v_date, 'facture_id', v_facture, 'facture_reliee_par', v_par, 'prix_reference', v_c.prix_reference,
                            'origine_reference', v_c.origine_reference, 'total_euros', v_c.total_euros, 'etat', v_c.etat);
end $$;

-- ------------------------------------------------------------------ 6. Les déclencheurs : les carnets sont refaits à CHAQUE changement
-- Tous APRÈS, PAR INSTRUCTION (tables de transition), un par table et par événement (PostgreSQL interdit deux événements avec une table de transition).
--   D-décision        factures_decisions (insertion) : accepter, refuser, rejet, rejet annulé, rouverte. Le SEUL qui regarde aussi les lignes de carnet d'une facture
--                     qui n'est plus acceptée (ses achats sortent).
--   D-ligne           lignes_facture_lues (insertion ; mise à jour : tampon d'archive).
--   D-ligne-corrigée  lignes_facture_corrigees (insertion ; mise à jour).
--   D-correction      factures_corrections (insertion).
--   D-lien-article    lignes_facture_articles (insertion ; mise à jour) : un changement d'article déplace l'achat d'un carnet à l'autre (anciens ET nouveaux articles).
--   D-identité        factures_identite (mise à jour) : seulement si test, fournisseur_id, etablissement_id ou fournisseur_siren change.
--   D-fournisseur     fournisseurs (mise à jour) : seulement si « essai » change, ou si « le nom commence par TEST » change.
--   D-résultat        resultats_decisions (insertion ; mise à jour : tampon d'archive) : l'article de la décision, si elle a un réglage.
--   D-décision-hausse decisions_hausses (mise à jour : tampon d'archive) : l'article, si la décision a un carnet de négociation (règle T7).
--   AUCUN sur factures_scans (pour une facture décidée, la vue factures garde le scan d'avant la décision : un scan neuf ne change aucun achat), ni sur les
--   rapprochements, les articles internes, les agences, les décisions de hausse AJOUTÉES, la période des Achats : ils ne changent aucun carnet.
-- SORTIE RAPIDE : tous sauf D-décision sortent, pour une facture qui n'est pas acceptée, sans rien lire d'autre ni verrouiller (statut_de_facture, 004). Elle est
-- écrite DANS chaque fonction de déclencheur : un robot (qui n'écrit que des factures « à valider ») n'appelle ainsi aucune fonction neuve et n'a besoin d'aucun droit.
-- SOUS UN RÔLE DE ROBOT (n8n, lecture IA, courrier, indicateurs) : AUCUN déclencheur ne refait rien, et aucun n'appelle une fonction neuve (les robots n'ont aucun droit
-- sur les carnets, et leur écriture ne doit jamais échouer à cause d'eux). Les robots n'écrivent que des factures « à valider », qui ne comptent dans aucun carnet ;
-- si un robot écrivait quand même une facture acceptée (le catalogue laisse n8n ajouter une décision ou une correction), les carnets ne suivraient pas tout de suite :
-- la vue de contrôle le montre et le passage du jour (4.6, lancé par la porte) le répare. La règle « rôle de robot » est celle de 121
-- (facture_main_appelant_robot), écrite en clair dans chaque fonction pour ne donner aux robots aucun droit sur une fonction de plus.
-- Articles touchés : ceux des lignes de la facture APRÈS l'écriture (liens en vigueur) ET AVANT (lignes de carnet en vigueur qui portent la facture), refaits dans
-- l'ordre des identifiants (verrous pris dans le même ordre).
create or replace function public.carnets_refaire_factures(p_factures uuid[], p_decision boolean) returns void
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_f uuid; v_a uuid; v_acceptee boolean; v_articles uuid[] := '{}'; v_x uuid[];
begin
  for v_f in select distinct f from unnest(p_factures) f where f is not null order by 1 loop
    v_acceptee := public.statut_de_facture(v_f) = 'acceptee';
    if not v_acceptee and not p_decision then continue; end if;   -- sortie rapide
    select coalesce(array_agg(distinct s.a), '{}') into v_x
      from (select la.article_fournisseur_id as a
              from public.lignes_facture_lues ll
              join public.lignes_facture_articles la on la.ligne_id = ll.id and la.espace_id = ll.espace_id and la.archive_le is null
             where v_acceptee and ll.facture_id = v_f and ll.archive_le is null
            union
            select c.article_fournisseur_id
              from public.carnets_hausses_lignes l
              join public.carnets_hausses c on c.id = l.carnet_id and c.espace_id = l.espace_id
             where l.facture_id = v_f and l.archive_le is null) s;
    v_articles := v_articles || v_x;
  end loop;
  for v_a in select distinct a from unnest(v_articles) a order by 1 loop
    perform public.refaire_carnets_article(v_a);
  end loop;
end $$;

create or replace function public.carnets_apres_decision() returns trigger
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
begin
  -- Sous un rôle de robot : rien (voir « SOUS UN RÔLE DE ROBOT » plus haut).
  if current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                               and pg_has_role(current_user, r.oid, 'USAGE'))) then
    return null;
  end if;
  perform public.carnets_refaire_factures(array(select n.facture_id from nouvelles n), true);
  return null;
end $$;

create or replace function public.carnets_apres_ajout() returns trigger
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_ids uuid[];
begin
  -- Sous un rôle de robot : rien (voir « SOUS UN RÔLE DE ROBOT » plus haut).
  if current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                               and pg_has_role(current_user, r.oid, 'USAGE'))) then
    return null;
  end if;
  -- Sortie rapide ICI (et non dans une fonction appelée) : un robot qui écrit une facture « à valider » n'appelle ainsi aucune fonction neuve.
  v_ids := array(select distinct n.facture_id from nouvelles n where n.facture_id is not null and public.statut_de_facture(n.facture_id) = 'acceptee');
  if cardinality(v_ids) = 0 then return null; end if;
  perform public.carnets_refaire_factures(v_ids, false);
  return null;
end $$;

create or replace function public.carnets_apres_modification() returns trigger
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_ids uuid[];
begin
  -- Sous un rôle de robot : rien (voir « SOUS UN RÔLE DE ROBOT » plus haut).
  if current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                               and pg_has_role(current_user, r.oid, 'USAGE'))) then
    return null;
  end if;
  v_ids := array(select x.f from (select n.facture_id as f from nouvelles n union select o.facture_id from anciennes o) x
                  where x.f is not null and public.statut_de_facture(x.f) = 'acceptee');
  if cardinality(v_ids) = 0 then return null; end if;
  perform public.carnets_refaire_factures(v_ids, false);
  return null;
end $$;

-- D-lien-article : lignes_facture_articles n'a pas de colonne facture_id ; la facture se retrouve par la ligne lue (pour la sortie rapide).
create or replace function public.carnets_apres_lien() returns trigger
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_a uuid;
begin
  -- Sous un rôle de robot : rien (voir « SOUS UN RÔLE DE ROBOT » plus haut).
  if current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                               and pg_has_role(current_user, r.oid, 'USAGE'))) then
    return null;
  end if;
  for v_a in select distinct x.article_fournisseur_id
               from (select n.ligne_id, n.article_fournisseur_id from nouvelles n) x
               join public.lignes_facture_lues ll on ll.id = x.ligne_id
              where public.statut_de_facture(ll.facture_id) = 'acceptee' order by 1 loop
    perform public.refaire_carnets_article(v_a);
  end loop;
  return null;
end $$;
create or replace function public.carnets_apres_lien_modifie() returns trigger
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_a uuid;
begin
  -- Sous un rôle de robot : rien (voir « SOUS UN RÔLE DE ROBOT » plus haut).
  if current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                               and pg_has_role(current_user, r.oid, 'USAGE'))) then
    return null;
  end if;
  for v_a in select distinct x.article_fournisseur_id
               from (select n.ligne_id, n.article_fournisseur_id from nouvelles n union select o.ligne_id, o.article_fournisseur_id from anciennes o) x
               join public.lignes_facture_lues ll on ll.id = x.ligne_id
              where public.statut_de_facture(ll.facture_id) = 'acceptee' order by 1 loop
    perform public.refaire_carnets_article(v_a);
  end loop;
  return null;
end $$;

-- D-identité et D-fournisseur : sous un rôle de robot, rien n'est refait (les robots n'ont aucun droit sur les carnets : limite connue, en-tête (e)). La règle
-- « rôle de robot » est celle de 121 (facture_main_appelant_robot), écrite ici en clair pour ne donner aux robots aucun droit sur une fonction de plus.
create or replace function public.carnets_apres_identite() returns trigger
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_ids uuid[];
begin
  select coalesce(array_agg(n.id), '{}') into v_ids
    from nouvelles n join anciennes o on o.id = n.id
   where (n.test, n.fournisseur_id, n.etablissement_id, n.fournisseur_siren) is distinct from (o.test, o.fournisseur_id, o.etablissement_id, o.fournisseur_siren);
  if cardinality(v_ids) = 0 then return null; end if;
  if current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                               and pg_has_role(current_user, r.oid, 'USAGE'))) then
    return null;
  end if;
  perform public.carnets_refaire_factures(v_ids, false);
  return null;
end $$;

create or replace function public.carnets_apres_fournisseur() returns trigger
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_ids uuid[]; v_a uuid;
begin
  select coalesce(array_agg(n.id), '{}') into v_ids
    from nouvelles n join anciennes o on o.id = n.id
   where n.essai is distinct from o.essai
      or (coalesce(btrim(n.nom), '') ilike 'TEST%') is distinct from (coalesce(btrim(o.nom), '') ilike 'TEST%');
  if cardinality(v_ids) = 0 then return null; end if;
  if current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                               and pg_has_role(current_user, r.oid, 'USAGE'))) then
    return null;
  end if;
  -- Les articles de ce fournisseur qui ont un achat relié ou un carnet (les autres n'ont rien à refaire).
  for v_a in select a.id from public.articles_fournisseur a
              where a.fournisseur_id = any (v_ids)
                and (exists (select 1 from public.lignes_facture_articles la where la.article_fournisseur_id = a.id and la.espace_id = a.espace_id and la.archive_le is null)
                     or exists (select 1 from public.carnets_hausses c where c.article_fournisseur_id = a.id and c.espace_id = a.espace_id and c.archive_le is null))
              order by a.id loop
    perform public.refaire_carnets_article(v_a);
  end loop;
  return null;
end $$;

create or replace function public.carnets_apres_resultat() returns trigger
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_a uuid;
begin
  -- Sous un rôle de robot : rien (voir « SOUS UN RÔLE DE ROBOT » plus haut).
  if current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                               and pg_has_role(current_user, r.oid, 'USAGE'))) then
    return null;
  end if;
  for v_a in select distinct d.article_fournisseur_id
               from nouvelles n join public.decisions_hausses d on d.id = n.decision_id
              where exists (select 1 from public.negociations_references r where r.decision_id = d.id and r.espace_id = d.espace_id and r.archive_le is null)
              order by 1 loop
    perform public.refaire_carnets_article(v_a);
  end loop;
  return null;
end $$;

create or replace function public.carnets_apres_decision_hausse() returns trigger
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_a uuid;
begin
  -- Sous un rôle de robot : rien (voir « SOUS UN RÔLE DE ROBOT » plus haut).
  if current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                               and pg_has_role(current_user, r.oid, 'USAGE'))) then
    return null;
  end if;
  for v_a in select distinct n.article_fournisseur_id
               from nouvelles n join anciennes o on o.id = n.id
              where n.archive_le is distinct from o.archive_le
                and exists (select 1 from public.carnets_hausses c where c.decision_id = n.id and c.espace_id = n.espace_id and c.sorte = 'negociation' and c.archive_le is null)
              order by 1 loop
    perform public.refaire_carnets_article(v_a);
  end loop;
  return null;
end $$;

drop trigger if exists zz_carnets_decision_ajout on public.factures_decisions;
create trigger zz_carnets_decision_ajout after insert on public.factures_decisions referencing new table as nouvelles
  for each statement execute function public.carnets_apres_decision();
drop trigger if exists zz_carnets_ligne_ajout on public.lignes_facture_lues;
create trigger zz_carnets_ligne_ajout after insert on public.lignes_facture_lues referencing new table as nouvelles
  for each statement execute function public.carnets_apres_ajout();
drop trigger if exists zz_carnets_ligne_modification on public.lignes_facture_lues;
create trigger zz_carnets_ligne_modification after update on public.lignes_facture_lues referencing old table as anciennes new table as nouvelles
  for each statement execute function public.carnets_apres_modification();
drop trigger if exists zz_carnets_ligne_corrigee_ajout on public.lignes_facture_corrigees;
create trigger zz_carnets_ligne_corrigee_ajout after insert on public.lignes_facture_corrigees referencing new table as nouvelles
  for each statement execute function public.carnets_apres_ajout();
drop trigger if exists zz_carnets_ligne_corrigee_modification on public.lignes_facture_corrigees;
create trigger zz_carnets_ligne_corrigee_modification after update on public.lignes_facture_corrigees referencing old table as anciennes new table as nouvelles
  for each statement execute function public.carnets_apres_modification();
drop trigger if exists zz_carnets_correction_ajout on public.factures_corrections;
create trigger zz_carnets_correction_ajout after insert on public.factures_corrections referencing new table as nouvelles
  for each statement execute function public.carnets_apres_ajout();
drop trigger if exists zz_carnets_lien_ajout on public.lignes_facture_articles;
create trigger zz_carnets_lien_ajout after insert on public.lignes_facture_articles referencing new table as nouvelles
  for each statement execute function public.carnets_apres_lien();
drop trigger if exists zz_carnets_lien_modification on public.lignes_facture_articles;
create trigger zz_carnets_lien_modification after update on public.lignes_facture_articles referencing old table as anciennes new table as nouvelles
  for each statement execute function public.carnets_apres_lien_modifie();
drop trigger if exists zz_carnets_identite_modification on public.factures_identite;
create trigger zz_carnets_identite_modification after update on public.factures_identite referencing old table as anciennes new table as nouvelles
  for each statement execute function public.carnets_apres_identite();
drop trigger if exists zz_carnets_fournisseur_modification on public.fournisseurs;
create trigger zz_carnets_fournisseur_modification after update on public.fournisseurs referencing old table as anciennes new table as nouvelles
  for each statement execute function public.carnets_apres_fournisseur();
drop trigger if exists zz_carnets_resultat_ajout on public.resultats_decisions;
create trigger zz_carnets_resultat_ajout after insert on public.resultats_decisions referencing new table as nouvelles
  for each statement execute function public.carnets_apres_resultat();
drop trigger if exists zz_carnets_resultat_modification on public.resultats_decisions;
create trigger zz_carnets_resultat_modification after update on public.resultats_decisions referencing new table as nouvelles
  for each statement execute function public.carnets_apres_resultat();
drop trigger if exists zz_carnets_decision_hausse_modification on public.decisions_hausses;
create trigger zz_carnets_decision_hausse_modification after update on public.decisions_hausses referencing old table as anciennes new table as nouvelles
  for each statement execute function public.carnets_apres_decision_hausse();

-- ------------------------------------------------------------------ 7. Les vues de lecture (security_invoker ; sommes et regroupements, sauf la vue de contrôle)
-- 7.1 Une ligne par carnet en vigueur, avec le fournisseur et le nom de l'article.
-- RÈGLE DE REJEU (162) : 162 AJOUTE des colonnes à la fin de cette vue et de v_carnets_negociations ; rejouer 137 après elle ne les retire pas (« create or replace
-- view » le refuserait) : chacune n'est créée ici que si elle n'a pas encore la colonne enjeu_an de 162.
do $vue$ begin
  if not exists (select 1 from pg_attribute a where a.attrelid = to_regclass('public.v_carnets_hausses') and a.attname = 'enjeu_an' and not a.attisdropped) then
    execute $v$
create or replace view public.v_carnets_hausses with (security_invoker = true) as
select c.id as carnet_id, c.article_fournisseur_id, a.fournisseur_id, a.designation, a.reference, c.sorte, c.date_depart, c.decision_id, c.date_arret,
       c.unite_normalisee, c.prix_reference, c.origine_reference, c.reference_ligne_id, c.reference_facture_id, c.reference_date, c.etat, c.total_euros, c.total_quantite, c.depense_ht,
       c.dernier_prix, c.date_dernier_achat, c.pourcentage, c.nb_achats, c.nb_hors_unite, c.refait_le
  from public.carnets_hausses c
  join public.articles_fournisseur a on a.id = c.article_fournisseur_id
 where c.archive_le is null;
    $v$;
  end if;
end $vue$;
comment on view public.v_carnets_hausses is 'Les carnets du coût des hausses en vigueur, un par article de fournisseur et par date de départ (ou par négociation), avec le fournisseur et le nom de l''article.';

-- 7.2 Par fournisseur et par date de départ (carnets permanents). Total = carnets calculés (états calcule et premier_achat) ; pourcentage = moyenne des pourcentages
-- des articles, pondérée par ce qui a été dépensé sur chacun depuis la date (Q6 : 300 € à +10 % et 100 € à +30 % donnent +15 %).
create or replace view public.v_carnets_hausses_fournisseurs with (security_invoker = true) as
select a.fournisseur_id, c.date_depart,
       sum(c.total_euros) filter (where c.etat in ('calcule', 'premier_achat')) as total_euros,
       sum(c.depense_ht) filter (where c.etat in ('calcule', 'premier_achat')) as depense_ht,
       round(sum(c.pourcentage * c.depense_ht) filter (where c.pourcentage is not null and c.depense_ht is not null)
             / nullif(sum(c.depense_ht) filter (where c.pourcentage is not null and c.depense_ht is not null), 0), 2) as pourcentage,
       (count(*) filter (where c.etat in ('calcule', 'premier_achat')))::integer as nb_articles_calcules,
       (count(*) filter (where c.etat in ('un_seul_achat', 'aucun_achat', 'sans_prix', 'hors_unite')))::integer as nb_articles_sans_calcul
  from public.carnets_hausses c
  join public.articles_fournisseur a on a.id = c.article_fournisseur_id
 where c.archive_le is null and c.sorte = 'annuel'
 group by a.fournisseur_id, c.date_depart;
comment on view public.v_carnets_hausses_fournisseurs is 'Le coût des hausses par fournisseur et par date de départ : somme des carnets permanents calculés, pourcentage pondéré par la dépense, nombre d''articles calculés et sans calcul.';

-- 7.3 Par fournisseur, date de départ et mois : les lignes comptées des carnets permanents calculés (la somme des mois = le total du fournisseur).
create or replace view public.v_carnets_hausses_mois with (security_invoker = true) as
select a.fournisseur_id, c.date_depart, (date_trunc('month', l.date_achat::timestamp))::date as mois,
       sum(l.montant) as total_euros, sum(l.quantite) as total_quantite, (count(*))::integer as nb_achats
  from public.carnets_hausses_lignes l
  join public.carnets_hausses c on c.id = l.carnet_id
  join public.articles_fournisseur a on a.id = c.article_fournisseur_id
 where l.archive_le is null and l.compte and c.archive_le is null and c.sorte = 'annuel' and c.etat in ('calcule', 'premier_achat')
 group by a.fournisseur_id, c.date_depart, (date_trunc('month', l.date_achat::timestamp))::date;
comment on view public.v_carnets_hausses_mois is 'Le coût des hausses mois par mois, par fournisseur et par date de départ (lignes comptées des carnets permanents calculés).';

-- 7.4 Par négociation en vigueur : les chiffres de son carnet ; sans carnet (négociation ouverte avant la machine) : etat = sans_carnet, le reste vide.
do $vue$ begin
  if not exists (select 1 from pg_attribute a where a.attrelid = to_regclass('public.v_carnets_negociations') and a.attname = 'enjeu_an' and not a.attisdropped) then
    execute $v$
create or replace view public.v_carnets_negociations with (security_invoker = true) as
select d.id as decision_id, d.article_fournisseur_id, a.fournisseur_id, c.id as carnet_id, coalesce(c.etat, 'sans_carnet') as etat,
       c.date_depart as date_reference, c.date_arret, c.unite_normalisee, c.prix_reference, c.origine_reference, c.reference_facture_id, c.reference_date,
       c.total_euros, c.total_quantite, c.depense_ht, c.dernier_prix, c.date_dernier_achat, c.pourcentage, c.nb_achats, c.nb_hors_unite, c.refait_le,
       n.facture_id, n.facture_reliee_par
  from public.decisions_hausses d
  join public.articles_fournisseur a on a.id = d.article_fournisseur_id
  left join public.carnets_hausses c on c.decision_id = d.id and c.sorte = 'negociation' and c.archive_le is null
  left join public.negociations_references n on n.decision_id = d.id and n.archive_le is null and c.id is not null
 where d.decision = 'a_negocier' and d.archive_le is null;
    $v$;
  end if;
end $vue$;
comment on view public.v_carnets_negociations is 'Une ligne par négociation en vigueur : les chiffres de son carnet (avoir demandé = total_euros). Sans carnet : etat = sans_carnet et le reste vide.';

-- 7.5 LA VUE DE CONTRÔLE (calcul compliqué annoncé C2 : elle relit TOUS les achats de l'espace ; jamais lue par un écran). VIDE = tout est juste.
--   manque  : un achat de v_td_prix_lignes absent du plus ancien carnet permanent de son article (ou article sans carnet) ;
--   en_trop : une ligne rangée dans ce carnet qui n'est plus un achat ;
--   total   : un carnet dont total_euros diffère de la somme de ses lignes comptées ;
--   date_trop_ancienne : un achat daté avant le plancher des carnets permanents (complément de T3), dans aucun carnet : la date de la facture est sans doute
--             mal lue. Rien à refaire : c'est la date qu'il faut corriger (le passage du jour ne s'en occupe pas).
-- Elle ne recalcule pas le prix de référence.
create or replace view public.v_carnets_hausses_ecarts with (security_invoker = true) as
with calcule as (
  select v.article_fournisseur_id, v.ligne_id, v.facture_id, v.date_prix as date_achat, v.quantite, v.montant_ht, v.unite_normalisee
    from public.v_td_prix_lignes v
   where v.article_fournisseur_id is not null
), range as (
  select c.article_fournisseur_id, l.ligne_id, l.facture_id, l.date_achat, l.quantite, l.montant_ht, l.unite_normalisee
    from public.carnets_hausses_lignes l
    join public.carnets_hausses c on c.id = l.carnet_id
   where l.archive_le is null and c.archive_le is null and c.sorte = 'annuel'
     and c.date_depart = (select min(c2.date_depart) from public.carnets_hausses c2
                           where c2.article_fournisseur_id = c.article_fournisseur_id and c2.sorte = 'annuel' and c2.archive_le is null)
)
select case when x.date_achat < make_date(public.carnets_annee_plancher(), 1, 1) then 'date_trop_ancienne' else 'manque' end::text as sens, x.article_fournisseur_id, null::uuid as carnet_id, x.ligne_id, x.facture_id, x.date_achat, x.quantite, x.montant_ht, x.unite_normalisee,
       null::numeric as total_range, null::numeric as total_lignes
  from (select * from calcule except all select * from range) x
union all
select 'en_trop'::text, y.article_fournisseur_id, null::uuid, y.ligne_id, y.facture_id, y.date_achat, y.quantite, y.montant_ht, y.unite_normalisee, null::numeric, null::numeric
  from (select * from range except all select * from calcule) y
union all
select 'total'::text, c.article_fournisseur_id, c.id, null::uuid, null::uuid, null::date, null::numeric, null::numeric, null::text, c.total_euros, s.somme
  from public.carnets_hausses c
  left join lateral (select sum(l.montant) as somme from public.carnets_hausses_lignes l
                      where l.carnet_id = c.id and l.archive_le is null and l.compte) s on true
 where c.archive_le is null
   and c.total_euros is distinct from (case when c.etat in ('calcule', 'premier_achat') then coalesce(s.somme, 0) end);
comment on view public.v_carnets_hausses_ecarts is 'Contrôle des carnets du coût des hausses : achats absents des carnets (manque), lignes rangées qui ne sont plus des achats (en_trop), totaux différents de la somme des lignes (total), achats datés avant le plancher des carnets permanents (date_trop_ancienne : date de facture à corriger). Vide = tout est juste. Jamais lue par un écran.';

-- ------------------------------------------------------------------ 8. Les droits, rôle par rôle (refaits à CHAQUE passage ; 007 redonne tout à porte, n8n et indicateurs)
-- Écriture des carnets : seulement la porte (et le propriétaire) : elle seule écrit sur une facture ACCEPTÉE. Les robots (n8n, lecture IA, courrier) et les
-- indicateurs ne reçoivent AUCUN droit sur les trois tables, les vues ni les fonctions neuves (le test 60 ne change pas). Décision du codeur : les indicateurs ne
-- lisent pas non plus les vues (aucun écran ne les lit dans cette PR ; la PR 2 décidera).
revoke all on public.carnets_hausses, public.carnets_hausses_lignes, public.negociations_references from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert, update on public.carnets_hausses, public.carnets_hausses_lignes to porte;   -- le cadenas refuse tout ce qui ne vient pas de la fonction
grant select, insert on public.negociations_references to porte;
grant update (archive_le) on public.negociations_references to porte;
revoke all on public.v_carnets_hausses, public.v_carnets_hausses_fournisseurs, public.v_carnets_hausses_mois, public.v_carnets_negociations, public.v_carnets_hausses_ecarts
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_carnets_hausses, public.v_carnets_hausses_fournisseurs, public.v_carnets_hausses_mois, public.v_carnets_negociations, public.v_carnets_hausses_ecarts to porte;
do $$
declare f record;
begin
  -- Toutes les fonctions de ce fichier : retirées à tout le monde (007 rend « execute » à porte, n8n et indicateurs), puis rendues une à une.
  for f in select p.oid::regprocedure as sig, p.prokind from pg_proc p where p.pronamespace = 'public'::regnamespace
              and p.proname in ('carnets_hausses_garde', 'negociations_references_garde', 'carnets_montant_ligne', 'carnets_date_arret', 'carnets_premiere_annee', 'carnets_annee_plancher', 'carnets_pourcentage',
                                'carnets_etat_tout_hors_unite', 'carnets_prix_facture', 'carnets_suggestion_negociation', 'carnets_archiver_negociation',
                                'carnets_achats_article', 'carnets_calculer', 'refaire_carnets_article', 'carnets_refaire_tout', 'carnets_reprendre',
                                'carnets_passage_du_jour', 'regler_reference_negociation', 'carnets_refaire_factures', 'carnets_apres_decision', 'carnets_apres_ajout',
                                'carnets_apres_modification', 'carnets_apres_lien', 'carnets_apres_lien_modifie', 'carnets_apres_identite', 'carnets_apres_fournisseur',
                                'carnets_apres_resultat', 'carnets_apres_decision_hausse') loop
    execute format('revoke all on %s %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture',
                   case when f.prokind = 'p' then 'procedure' else 'function' end, f.sig);
  end loop;
end $$;
-- La porte : tout ce que ses écritures déclenchent, le réglage d'une négociation et le passage du jour.
grant execute on function public.carnets_hausses_garde(), public.negociations_references_garde(), public.carnets_montant_ligne(numeric, numeric, numeric),
  public.carnets_date_arret(uuid), public.carnets_premiere_annee(integer), public.carnets_annee_plancher(), public.carnets_pourcentage(numeric, numeric),
  public.carnets_etat_tout_hors_unite(), public.carnets_prix_facture(jsonb, uuid, text),
  public.carnets_suggestion_negociation(jsonb, uuid), public.carnets_archiver_negociation(uuid), public.carnets_achats_article(uuid),
  public.carnets_calculer(jsonb, text, date, date, numeric, text, uuid), public.refaire_carnets_article(uuid), public.carnets_passage_du_jour(integer),
  public.regler_reference_negociation(uuid, uuid, date, numeric, text, text, uuid), public.carnets_refaire_factures(uuid[], boolean),
  public.carnets_apres_decision(), public.carnets_apres_ajout(), public.carnets_apres_modification(), public.carnets_apres_lien(), public.carnets_apres_lien_modifie(),
  public.carnets_apres_identite(), public.carnets_apres_fournisseur(), public.carnets_apres_resultat(), public.carnets_apres_decision_hausse() to porte;
-- carnets_refaire_tout() et la procédure carnets_reprendre() : à PERSONNE (propriétaire seul).

-- ------------------------------------------------------------------ 9. Le registre, les listes, le mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('carnets_hausses', 'source', null, null, false,
   'Les carnets du coût des hausses, un par article de fournisseur et par date de départ (ou par négociation) : résultat calculé, refait par la base à chaque changement d''une facture ; jamais écrit par une personne.',
   'Un carnet en vigueur au plus par article et date de départ, ou par négociation (index uniques partiels).'),
  ('carnets_hausses_lignes', 'source', null, null, false,
   'Les lignes des carnets du coût des hausses, une par achat et par carnet (quantité, prix payé, écart, montant) : résultat calculé, refait par la base ; jamais écrit par une personne.',
   'Une ligne en vigueur au plus par carnet et par ligne de facture (index unique partiel) ; les lignes archivées gardent l''histoire.'),
  ('negociations_references', 'source', null, null, false,
   'Les réglages d''une négociation choisis par une personne : date de référence, prix tapé, facture reliée. Un réglage ne se modifie pas : un nouveau l''archive.',
   'Un réglage ne se modifie pas : un nouveau archive l''ancien (un seul en vigueur par négociation, index unique).')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_listes_fermees();
select public.poser_contrainte_liste('negociations_references', 'negociations_references_decide_par_liste', 'public.est_personne_valide(decide_par)');
select public.poser_liste_tables_journal();
select public.poser_id_fige('carnets_hausses');
select public.poser_id_fige('carnets_hausses_lignes');
select public.poser_id_fige('negociations_references');
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Les carnets du coût des hausses sont calculés par la base, depuis les factures acceptées.'
 where objet in ('carnets_hausses', 'carnets_hausses_lignes');
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'La date et le prix de référence d''une négociation se règlent dans l''écran de la négociation.'
 where objet = 'negociations_references';
-- Ce que les cadenas refusent, le mode d'emploi le dit (le test 14 compare les deux) : aucune colonne ne se modifie.
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select 'carnets_hausses', c, 'calcule', 'non', 'Le coût des hausses est calculé par la base depuis les factures acceptées : il ne se modifie pas.', true
  from unnest(array['article_fournisseur_id', 'sorte', 'date_depart', 'decision_id', 'date_arret', 'unite_normalisee', 'prix_reference', 'origine_reference', 'reference_ligne_id',
                    'reference_facture_id', 'reference_date', 'etat', 'total_euros', 'total_quantite', 'depense_ht', 'dernier_prix', 'date_dernier_achat', 'pourcentage',
                    'nb_achats', 'nb_hors_unite', 'refait_le', 'archive_le']) c
union all
select 'carnets_hausses_lignes', c, 'calcule', 'non', 'Le coût des hausses est calculé par la base depuis les factures acceptées : il ne se modifie pas.', true
  from unnest(array['carnet_id', 'ligne_id', 'facture_id', 'date_achat', 'facture_arrivee_le', 'quantite', 'montant_ht', 'prix_paye', 'unite_normalisee', 'compte',
                    'raison', 'ecart_unitaire', 'montant', 'archive_le']) c
union all
select 'negociations_references', c, 'saisi', 'non', 'Le réglage d''une négociation ne se modifie pas : on en enregistre un nouveau dans l''écran de la négociation.', true
  from unnest(array['decision_id', 'date_reference', 'prix_tape', 'origine_tape', 'facture_id', 'facture_reliee_par', 'decide_par', 'decide_par_id', 'decide_le',
                    'remplace_id', 'archive_le']) c
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050). LA REPRISE DE L'HISTORIQUE EST UN GESTE À PART : scripts/137-reprise.sql.
select public.preparer_espaces();
