-- 206 : SUPPRIMER une facture d'achat ou un bon de livraison reçu, AVEC UNE TRACE (25/12/2026). PAS ENCORE INSTALLÉE nulle part.
-- « Supprimer » ne supprime RIEN (règle de la base : jamais de vraie suppression) : une ligne de plus dans `achats_suppressions` (qui, quand, pourquoi), et la pièce
-- disparaît des vues. « Remettre » est une autre ligne. Modifie des données existantes : NON.
--
-- Ce que fait ce fichier :
--   1. achats_suppressions (AJOUT SEUL) et v_achats_supprimes (les pièces supprimées aujourd'hui, avec ce qu'il faut pour les reconnaître et les remettre).
--   2. supprimer_facture : REJETTE la facture si elle ne l'est pas déjà (tout ce qui exclut une facture rejetée l'exclut : totaux, hausses, BL, Trésorerie, doublons),
--      puis la cache de la vue factures (ses lignes ne comptent déjà plus : elle est rejetée). remettre_facture : l'inverse (le rejet posé par la suppression est annulé ; un rejet d'avant reste).
--   3. supprimer_bl : défait ses liens validés, puis le cache de v_bl_recus (d'où partent les vues de rapprochement). remettre_bl : l'inverse (liens à valider de nouveau).
--   4. Plus aucune décision ni correction sur une facture supprimée.
--   Qui : une PERSONNE, à l'écran ou par son assistant (jamais n8n ni un robot). Contrôlé ici, en plus du serveur.
--
-- Installation : APRÈS 113, 139, 157, 179 et 205 ; sauvegarde, répétition à blanc, une transaction. Rejouable.
-- APRÈS UN REJEU DE 004, 011, 074, 075, 108, 139, 185, 205 (les vues reprennent leur forme d'avant) ou de 007 (droits) : REJOUER 206.
-- Retour arrière : scripts/206-revenir.sql (les pièces supprimées réapparaissent, les factures restent rejetées ; la trace est gardée).
-- Absent chez les clients : functions-plateforme/ n'a pas les Achats.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.rejeter_facture(uuid, text, text, uuid, text, text, uuid)') is null or to_regprocedure('public.bl_lien_ecrire(uuid, text, uuid, text, boolean, uuid)') is null
     or to_regprocedure('public.facture_main_voie_permise()') is null or to_regclass('public.v_bl_recus') is null
     or to_regprocedure('public.factures_controles_apres_agence()') is null or to_regprocedure('public.repartition_apres_ajout()') is null then
    raise exception '206 demande les migrations 108, 113, 121, 139, 157 et 205';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. La trace
create or replace function public.liste_suppressions_gestes() returns text[] language sql immutable parallel safe as $$ select array['supprimer', 'remettre']::text[] $$;

create table if not exists public.achats_suppressions (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                 -- le dernier geste d'une pièce fait foi
  facture_id uuid,                                           -- la facture, ou
  bl_recu_id uuid,                                           -- le bon de livraison (un seul des deux)
  geste text not null,
  raison text check (raison is null or char_length(raison) between 1 and 200),
  rejet_pose boolean not null default false,                 -- la suppression a rejeté la facture : « Remettre » annule ce rejet
  -- De quoi reconnaître la pièce dans la liste des supprimées (copié au moment du geste).
  fournisseur text, numero text, date_piece date, montant_ttc numeric(12,2), nom_fichier text,
  type_document text check (type_document is null or type_document in ('facture', 'avoir')),
  constraint achats_suppressions_une_piece check ((facture_id is null) <> (bl_recu_id is null))
);
select public.poser_socle('achats_suppressions');
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_suppressions'::regclass and conname = 'achats_suppressions_facture_fk') then
    alter table public.achats_suppressions add constraint achats_suppressions_facture_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
    alter table public.achats_suppressions add constraint achats_suppressions_bl_fk foreign key (espace_id, bl_recu_id) references public.achats_bl_recus (espace_id, id);
  end if;
end $$;
create index if not exists achats_suppressions_facture_idx on public.achats_suppressions (espace_id, facture_id, ordre desc) where facture_id is not null;
create index if not exists achats_suppressions_bl_idx on public.achats_suppressions (espace_id, bl_recu_id, ordre desc) where bl_recu_id is not null;
drop trigger if exists achats_suppressions_ajout_seul on public.achats_suppressions;
create trigger achats_suppressions_ajout_seul before update on public.achats_suppressions for each row execute function public.ajout_seul();

-- La garde : aucune écriture directe ; chaque fonction pose le réglage local juste avant son ajout.
create or replace function public.achats_suppressions_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.suppression_par_fonction', true), '') <> 'oui' or not public.facture_main_voie_permise() then
    raise exception 'Une pièce se supprime par son bouton' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  return new;
end $$;
drop trigger if exists achats_suppressions_garde on public.achats_suppressions;
create trigger achats_suppressions_garde before insert on public.achats_suppressions for each row execute function public.achats_suppressions_garde();

create or replace view public.v_achats_supprimes with (security_invoker = true) as
select case when s.facture_id is not null then 'facture' else 'bl' end as objet_type, coalesce(s.facture_id, s.bl_recu_id) as objet_id, s.facture_id, s.bl_recu_id, s.cree_le as supprime_le, s.cree_par as supprime_par, s.raison, s.rejet_pose, s.fournisseur, s.numero, s.date_piece, s.montant_ttc, s.nom_fichier, s.type_document
  from public.achats_suppressions s
 where s.geste = 'supprimer'
   and not exists (select 1 from public.achats_suppressions r where r.espace_id = s.espace_id and r.facture_id = s.facture_id and r.ordre > s.ordre)
   and not exists (select 1 from public.achats_suppressions r where r.espace_id = s.espace_id and r.bl_recu_id = s.bl_recu_id and r.ordre > s.ordre);

-- ------------------------------------------------------------------ 2. Les gestes
create or replace function public.suppression_exiger_personne(p_qui text) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_moi text := public.utilisateur_courant();   -- la personne de la séance (posée par le serveur)
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Supprimer ou remettre se fait à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if not coalesce(public.est_personne_valide(v_moi), false) or btrim(coalesce(p_qui, '')) is distinct from v_moi then
    raise exception 'Supprimer ou remettre demande une personne (son adresse e-mail)' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  perform public.espace_obligatoire();
end $$;

create or replace function public.suppression_ecrire(p_type text, p_id uuid, p_geste text, p_raison text, p_rejet boolean,
                                                     p_fournisseur text, p_numero text, p_date date, p_ttc numeric, p_fichier text, p_type_document text) returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform public.suppression_exiger_personne(public.utilisateur_courant());   -- appelée en direct : la même voie et la même personne
  perform set_config('app.suppression_par_fonction', 'oui', true);
  insert into public.achats_suppressions (facture_id, bl_recu_id, geste, raison, rejet_pose, fournisseur, numero, date_piece, montant_ttc, nom_fichier, type_document)
  values (case when p_type = 'facture' then p_id end, case when p_type = 'bl' then p_id end, p_geste, p_raison, p_rejet, p_fournisseur, p_numero, p_date, p_ttc, p_fichier, p_type_document);
  perform set_config('app.suppression_par_fonction', '', true);
end $$;

create or replace function public.supprimer_facture(p_facture_id uuid, p_raison text, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_raison text := nullif(btrim(coalesce(p_raison, '')), ''); v_statut text; v_f record; v_rejet jsonb;
begin
  perform public.suppression_exiger_personne(p_qui);
  if char_length(v_raison) > 200 then
    raise exception 'La raison fait 200 caractères au plus' using errcode = 'P0001', detail = 'phrase_invalide';
  end if;
  perform 1 from public.factures_identite where id = p_facture_id for update;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if exists (select 1 from public.v_achats_supprimes z where z.facture_id = p_facture_id) then
    raise exception 'Cette facture est déjà supprimée' using errcode = 'P0001', detail = 'deja_supprimee';
  end if;
  select f.statut::text as statut, f.fournisseur, f.numero, f.date_facture, f.montant_ttc, f.type_document into v_f from public.factures f where f.id = p_facture_id;
  v_statut := public.statut_de_facture(p_facture_id)::text;
  if v_statut <> 'refusee' then
    v_rejet := public.rejeter_facture(p_facture_id, 'erreur', 'Facture supprimée' || coalesce(' : ' || v_raison, ''), null, v_statut, p_qui, p_qui_id);
  end if;
  perform public.suppression_ecrire('facture', p_facture_id, 'supprimer', v_raison, v_statut <> 'refusee', v_f.fournisseur, v_f.numero, v_f.date_facture, v_f.montant_ttc, null, v_f.type_document);
  perform public.journaliser_modification('factures', p_facture_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('supprimee', false), jsonb_build_object('supprimee', true, 'raison', v_raison));
  return jsonb_build_object('resultat', 'supprimee', 'suivis_en_cours', coalesce((v_rejet ->> 'suivis_en_cours')::integer, 0));
end $$;

create or replace function public.remettre_facture(p_facture_id uuid, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_s record; v_retour text := 'rejetee';
begin
  perform public.suppression_exiger_personne(p_qui);
  perform 1 from public.factures_identite where id = p_facture_id for update;
  select * into v_s from public.v_achats_supprimes z where z.facture_id = p_facture_id;
  if not found then
    raise exception 'Cette facture n''est pas supprimée' using errcode = 'P0001', detail = 'pas_supprimee';
  end if;
  perform public.suppression_ecrire('facture', p_facture_id, 'remettre', null, false, v_s.fournisseur, v_s.numero, v_s.date_piece, v_s.montant_ttc, null, v_s.type_document);
  if v_s.rejet_pose and public.statut_de_facture(p_facture_id) = 'refusee' then
    v_retour := public.annuler_rejet_facture(p_facture_id, 'Facture remise après suppression', p_qui, p_qui_id) ->> 'retour';
  end if;
  perform public.journaliser_modification('factures', p_facture_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('supprimee', true), jsonb_build_object('supprimee', false));
  return jsonb_build_object('resultat', 'remise', 'retour', v_retour);
end $$;

create or replace function public.supprimer_bl(p_bl_recu_id uuid, p_raison text, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_raison text := nullif(btrim(coalesce(p_raison, '')), ''); v_b record; l record; v_n integer := 0;
begin
  perform public.suppression_exiger_personne(p_qui);
  perform public.bl_exiger_personne();
  if char_length(v_raison) > 200 then
    raise exception 'La raison fait 200 caractères au plus' using errcode = 'P0001', detail = 'phrase_invalide';
  end if;
  perform public.bl_verrouiller(p_bl_recu_id);
  if not exists (select 1 from public.achats_bl_recus b where b.id = p_bl_recu_id) then
    raise exception 'Bon de livraison introuvable' using errcode = 'P0001', detail = 'bl_inconnu';
  end if;
  select r.fournisseur, r.numero, r.date_bon, r.nom_fichier into v_b from public.v_bl_recus r where r.bl_recu_id = p_bl_recu_id;
  if not found then
    raise exception 'Ce bon de livraison est déjà supprimé' using errcode = 'P0001', detail = 'deja_supprimee';
  end if;
  for l in select * from (select distinct on (x.facture_id, x.bon_numero) x.facture_id, x.bon_numero, x.geste
                            from public.achats_bl_liens x where x.bl_recu_id = p_bl_recu_id order by x.facture_id, x.bon_numero, x.ordre desc) d where d.geste = 'valide' loop
    perform public.bl_lien_ecrire(l.facture_id, l.bon_numero, p_bl_recu_id, 'defait', false, null);
    v_n := v_n + 1;
  end loop;
  perform public.suppression_ecrire('bl', p_bl_recu_id, 'supprimer', v_raison, false, v_b.fournisseur, v_b.numero, v_b.date_bon, null, v_b.nom_fichier, null);
  perform public.journaliser_modification('achats_bl_recus', p_bl_recu_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('supprime', false), jsonb_build_object('supprime', true, 'raison', v_raison, 'liens_defaits', v_n));
  return jsonb_build_object('resultat', 'supprime', 'liens_defaits', v_n);
end $$;

create or replace function public.remettre_bl(p_bl_recu_id uuid, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_s record;
begin
  perform public.suppression_exiger_personne(p_qui);
  perform public.bl_verrouiller(p_bl_recu_id);
  select * into v_s from public.v_achats_supprimes z where z.bl_recu_id = p_bl_recu_id;
  if not found then
    raise exception 'Ce bon de livraison n''est pas supprimé' using errcode = 'P0001', detail = 'pas_supprimee';
  end if;
  perform public.suppression_ecrire('bl', p_bl_recu_id, 'remettre', null, false, v_s.fournisseur, v_s.numero, v_s.date_piece, null, v_s.nom_fichier, null);
  perform public.journaliser_modification('achats_bl_recus', p_bl_recu_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('supprime', true), jsonb_build_object('supprime', false));
  return jsonb_build_object('resultat', 'remis');
end $$;

-- ------------------------------------------------------------------ 3. Une facture supprimée ne se décide plus et ne se corrige plus (elle se remet d'abord)
create or replace function public.facture_supprimee_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.v_achats_supprimes z where z.facture_id = new.facture_id) then
    raise exception 'Cette facture est supprimée : remets-la d''abord' using errcode = 'P0001', detail = 'facture_supprimee';
  end if;
  return new;
end $$;
drop trigger if exists aa_supprimee_garde on public.factures_decisions;
create trigger aa_supprimee_garde before insert on public.factures_decisions for each row execute function public.facture_supprimee_garde();
drop trigger if exists aa_supprimee_garde on public.factures_corrections;
create trigger aa_supprimee_garde before insert on public.factures_corrections for each row execute function public.facture_supprimee_garde();

-- La répartition RANGÉE (108) lit la vue factures : elle est refaite à chaque suppression et à chaque remise, comme à chaque décision (D1 à D7).
drop trigger if exists zz_repartition_d8_ajout on public.achats_suppressions;
create trigger zz_repartition_d8_ajout after insert on public.achats_suppressions referencing new table as nouvelles
  for each statement execute function public.repartition_apres_ajout();

-- ------------------------------------------------------------------ 4. Les vues : MOT POUR MOT celles de 205 et 139, plus UNE condition chacune (« -- 206 »)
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
    -- 205 : les colonnes nommées une par une, à la place de « d0.* » (seul changement par rapport à 075).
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
) lg on true
where not exists (select 1 from public.v_achats_supprimes z where z.facture_id = v.id);   -- 206

create or replace view public.v_bl_recus with (security_invoker = true) as
select b.id as bl_recu_id, b.recu_le, b.nom_fichier, b.type_mime, b.fichier_path,
       c.numero, c.cle, c.fournisseur, c.siren, c.date_bon,
       c.etat, c.raison, public.bl_raison_texte(c.raison) as raison_texte,
       c.origine as numero_origine, ia.numero as numero_lu_ia, ia.etat as etat_lu_ia, ia.raison as raison_lu_ia,
       c.cree_le as lu_le, c.cree_par as lu_par, c.ordre as ordre_vu
  from public.achats_bl_recus b
  left join lateral (select max(r.ordre) as o from public.achats_bl_lectures r
                      where r.espace_id = b.espace_id and r.bl_recu_id = b.id and r.origine = 'personne' and r.geste = 'remise') rm on true
  left join lateral (select p.id from public.achats_bl_lectures p
                      where p.espace_id = b.espace_id and p.bl_recu_id = b.id and p.origine = 'personne' and p.geste = 'saisie' and p.ordre > coalesce(rm.o, 0)
                      order by p.ordre desc limit 1) ps on true
  left join lateral (select i.id, i.numero, i.etat, i.raison from public.achats_bl_lectures i
                      where i.espace_id = b.espace_id and i.bl_recu_id = b.id and i.origine = 'ia' order by i.ordre desc limit 1) ia on true
  left join public.achats_bl_lectures c on c.espace_id = b.espace_id and c.id = coalesce(ps.id, ia.id)
 where not exists (select 1 from public.v_achats_supprimes z where z.bl_recu_id = b.id);   -- 206

-- ------------------------------------------------------------------ 5. Droits (007 redonne tout au rejeu : repris ici à CHAQUE passage)
revoke all on public.achats_suppressions, public.v_achats_supprimes from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant insert on public.achats_suppressions to porte;   -- les fonctions (droits de l'appelant) écrivent ; la garde refuse tout le reste
-- Les vues ci-dessus lisent avec les droits de l'appelant : tout rôle qui lisait les factures ou les BL doit lire la trace.
do $$
declare r text;
begin
  foreach r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    if has_any_column_privilege(r, 'public.factures_identite', 'select')  or has_any_column_privilege(r, 'public.achats_bl_recus', 'select') then
      execute format('grant select on public.achats_suppressions, public.v_achats_supprimes to %I', r);
    end if;
  end loop;
end $$;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('liste_suppressions_gestes', 'achats_suppressions_garde', 'suppression_exiger_personne', 'suppression_ecrire',
                                'supprimer_facture', 'remettre_facture', 'supprimer_bl', 'remettre_bl', 'facture_supprimee_garde') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f.sig);
    if f.proname not like '%\_garde' then execute format('grant execute on function %s to porte', f.sig); end if;
    if f.proname like 'liste\_%' then execute format('grant execute on function %s to robot_reflets', f.sig); end if;
  end loop;
end $$;

-- ------------------------------------------------------------------ 6. Registre, listes fermées, « par où », identifiant figé, mode d'emploi
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('achats_suppressions', 'source', null, null, false,
   'La trace de chaque facture ou bon de livraison supprimé ou remis : qui, quand, pourquoi. Rien n''est effacé : la pièce est seulement cachée. Ajout seul.',
   'Ajout seul : aucune ligne ne se modifie ; le dernier geste d''une pièce fait foi.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier, archive_le = null;
-- 185 : la suppression fait refaire la répartition rangée (déclencheur D8 plus haut).
update public.registre_tables set calcule_depuis = calcule_depuis || 'achats_suppressions'::text
 where espace_id = public.espace_modele() and nom_table = 'affectations_reparties' and not ('achats_suppressions' = any (calcule_depuis));
select public.poser_listes_socle('achats_suppressions');
select public.poser_contrainte_liste('achats_suppressions', 'achats_suppressions_geste_liste', 'geste = any (public.liste_suppressions_gestes())');
select public.poser_liste_tables_journal();
select public.poser_par_ou('achats_suppressions');
select public.poser_id_fige('achats_suppressions');
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Une pièce se supprime et se remet par ses boutons, pas dans un tableau de données.'
 where objet = 'achats_suppressions';
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true, phrase_cadenas = 'Une trace ne change jamais : le geste suivant est une ligne de plus.'
 where objet = 'achats_suppressions' and champ in ('facture_id', 'bl_recu_id', 'geste', 'raison', 'rejet_pose', 'fournisseur', 'numero', 'date_piece', 'montant_ttc', 'nom_fichier', 'type_document');
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
select public.preparer_espaces();
