-- 184 : LES MÊMES DROITS ET LA MÊME VUE factures EN UN PASSAGE OU APRÈS UN REJEU (24/12/2026 ; suite de 073, 075, 113 et 117, sur le modèle de 076).
-- PAS ENCORE INSTALLÉE. À installer APRÈS 073, 075, 113 et 117 (garde en tête). Sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'). Rejouable. Modifie des données existantes : NON. Aucune table, colonne ni ligne touchée ; la vue factures rend exactement la même chose.
--
-- LE DÉFAUT (essais E7 et E12 de tester-espace-partout.mjs) : trois objets dépendaient du nombre de passages des migrations.
--   1. article_avec_decisions (073) et factures_fin_archivage (117) retirent seulement le droit de « public ». Au premier passage, personne d'autre ne l'a ; à un
--      rejeu, 007 le donne à porte, robot_reflets et indicateurs, et rien ne le reprend.
--   2. La vue factures (075) lit « d0.* » : PostgreSQL fige la liste des colonnes le jour où la vue est créée. 113 ajoute ensuite original_id à factures_decisions :
--      la vue ne la connaît pas au premier passage, et la connaît (sans s'en servir) après un rejeu.
--
-- LA CORRECTION :
--   1. ces droits sont retirés. Personne n'en a besoin : article_avec_decisions n'est lancée que par 073 et par les deux gestes du propriétaire de la base (fermés à
--      tous les rôles) ; factures_fin_archivage est la fonction d'un déclencheur (PostgreSQL ne demande pas ce droit à celui qui écrit la facture) ;
--   2. la vue de 075, MOT POUR MOT, sauf « d0.* » remplacé par les huit colonnes dont elle se sert. Une colonne ajoutée plus tard ne la changera plus.
--
-- CE QU'ELLE NE CORRIGE PAS (E7 et E12 restent rouges) : r1_installee_le (104), liens_arrivee_installee_le (114) et bl_lecture_depuis (139) gardent exprès la date d'installation de
-- leur base, donc deux bases diffèrent toujours ; et chaque rejeu de 120 repose cinq étiquettes que 129 retire aussitôt (des lignes de journal en plus).
--
-- APRÈS UN REJEU DE 007 OU DE 075 : REJOUER 184. Pas de script de retour arrière (comme 076) : rien ne change pour personne.

do $$ begin
  if to_regprocedure('public.article_avec_decisions(uuid)') is null or to_regprocedure('public.factures_fin_archivage()') is null
     or to_regclass('public.lignes_facture_corrigees') is null
     or not exists (select 1 from pg_attribute where attrelid = to_regclass('public.factures_decisions') and attname = 'original_id' and not attisdropped) then
    raise exception '184 demande les migrations 073, 075, 113 et 117';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les droits
revoke all on function public.article_avec_decisions(uuid) from public, porte, robot_reflets, indicateurs;
revoke all on function public.factures_fin_archivage() from public, porte, robot_reflets, indicateurs;

-- ------------------------------------------------------------------ 2. La vue factures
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
    -- 184 : les colonnes nommées une par une, à la place de « d0.* » (seul changement par rapport à 075).
    select d0.decision, d0.motif_refus, d0.decide_le, d0.decide_par, d0.alertes_a_la_decision, d0.acceptee_malgre_alerte, d0.motif_acceptation, d0.decide_par_id
      from public.factures_decisions d0 where d0.facture_id = i.id order by d0.rang desc limit 1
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
