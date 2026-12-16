-- 113 : REJETER UNE FACTURE (4 motifs) ET ANNULER LE REJET (spec 10 « Factures, simplification », PR 10a = partie A ; base seule : aucun écran).
-- PLAN : PAS ENCORE INSTALLÉE. À installer APRÈS 104 (état des factures, R1) : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après, accord de
-- Jérôme. Aucune ligne existante n'est réécrite ; aucune table nouvelle ; une colonne ajoutée ; aucune fonction « security definer ». Rejouable.
--
-- Consignes de Jérôme : « un document envoyé comme facture qui n'est pas une facture est REJETÉ » (12/12) ; doublon : « le motif nous suffit comme information » (15/12) ;
-- « l'outil avertit, il ne bloque pas ».
--
-- Ce que fait ce fichier :
--   1. La table factures_decisions (ajout seul) :
--      - la liste des décisions s'élargit à « rejet_annule » (l'annulation d'un rejet ; lue « à valider » par la vue factures, comme « rouverte » : la vue n'est PAS redéfinie) ;
--      - la colonne motif_type EXISTE DÉJÀ (009, liste fermée liste_motifs_decision(), défaut « non_precise ») : elle est réutilisée. Sa liste reçoit « fraude », « erreur »
--        et « pas_une_facture » (« doublon » y était déjà). Ces quatre motifs ne vont que sur une décision « refuser » (contrainte) ;
--      - colonne neuve original_id (la facture dont celle-ci est le doublon) : même espace (clé étrangère), jamais la facture elle-même, seulement avec le motif « doublon » ;
--      - ancien_statut : « acceptee » permis sur un « refuser » (rejet d'une facture dont l'agence était choisie), « refusee » obligatoire sur un « rejet_annule » ;
--      - un « rejet_annule » porte une phrase de 3 à 500 caractères (motif).
--   2. Le cadenas factures_decisions_garde (004) est redéfini : un « refuser » sur une facture dont l'agence est choisie (acceptee) n'est permis que si la marque de transaction
--      app.rejet_interne = cette facture (posée seulement par rejeter_facture, modèle app.rattachement_interne) ; un « rejet_annule » n'est permis que sur une facture REJETÉE
--      (refusee) ; partout ailleurs, la règle de 004 est inchangée (le « refuser » direct sur une acceptée reste refusé : facture_decidee_figee).
--   3. rejeter_facture(facture, motif_type, phrase, original, ancien_statut_vu, qui, qui_id) : facture « à valider » ou dont l'agence est choisie ; jamais déjà rejetée ;
--      ancien_statut_vu différent du statut réel : a_change. UNE ligne « refuser » (motif_refus = « Fraude », « Erreur », « Ce n'est pas une facture » ou « Doublon »,
--      suivi de « : <phrase> » s'il y en a une ; phrase obligatoire pour fraude et erreur). L'identité (agence, chantier, fournisseur), les cases de R1, les liens ligne → article
--      et les marques « Traitée » ne sont PAS touchés. L'original (motif doublon) est seulement VÉRIFIÉ (même espace, existe, pas elle-même, pas rejeté) : la base ne le
--      cherche pas. Rend { statut, ancien_statut, suivis_en_cours } (suivis_en_cours : contestations de la facture et décisions de hausse en cours sur ses articles ; elles restent).
--   4. annuler_rejet_facture(facture, phrase, qui, qui_id) : facture rejetée seulement ; une ligne « rejet_annule ». Les cases de R1 ne sont pas remises « à valider ». Si la
--      facture avait son agence choisie avant le rejet (ancien_statut = acceptee), elle est remise « agence choisie » DANS LA MÊME TRANSACTION, par la même règle que
--      l'acceptation (déclencheur de la vue factures) : même agence, même chantier, alertes, marque et motif copiés de la dernière acceptation, décideur = la personne qui
--      annule (« Traitée le/par » portent donc la date et l'auteur de l'annulation). TOUT refus de cette remise (agence désactivée, chantier fermé, doublon déjà accepté, IBAN
--      déclaré faux ailleurs, rangement des parts…) est attrapé par un point de reprise : la facture reste « à traiter », la réponse le dit (retour a_traiter + raison).
--      Jamais une erreur, jamais un rejet qui reste. Rend { retour : acceptee | a_traiter, raison }.
--   5. La vue neuve factures_rejets (calcul simple) : par facture rejetée, le motif, l'original et son numéro, la date et l'auteur du rejet ; pour une facture désignée
--      comme original, la liste des factures rejetées qui la désignent (original_de). Porte seulement (écran et assistant) ; jamais n8n.
--   6. Les libellés du journal : journal_decisions (004) rend la phrase d'un « rejet_annule » comme celle d'un « rouverte » ; v_td_journal_decisions (006) dit « Rejet annulé ».
--   7. Droits (modèle 104) : les deux fonctions et la vue pour porte seulement ; n8n, indicateurs, robot_courrier, robot_lecture : rien.
-- Effets d'un rejet sur les chiffres (vérifiés par le test 113) : toutes les vues de chiffres filtrent le statut lu dans la vue factures (dernière décision) : une facture
-- rejetée ne compte plus nulle part (coûts par chantier, prix, hausses, tableau de bord) ; elle revient à l'annulation. Trésorerie : tresorerie_facture_a_ecarter (083)
-- écarte déjà une facture refusée ; une ligne déjà ENGAGÉE (échéance réglée ou en délégation) n'est pas touchée par la routine (le contrôle de nuit la compte à part).
-- La répartition rangée (108) est refaite à CHAQUE décision (déclencheur D6) : le rejet et son annulation passent par elle.
--
-- RÈGLE RECOPIÉE (à ne pas oublier) : le bloc de remise d'annuler_rejet_facture refait le contrôle « IBAN déclaré faux ailleurs » de decider_facture (041), recopié
-- (iban_faux_ailleurs + avertissement « iban-partage » rouge déjà accepté). La future PR D (migration 115, qui lève ce refus de decider_facture) devra corriger AUSSI cet
-- exemplaire ; si elle RETIRE la fonction iban_faux_ailleurs, le rejeu de 113 casse : 115 redéfinit alors annuler_rejet_facture sans ce contrôle.
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 104. Après un rejeu de 004 (garde, journal_decisions) ou de 006 (v_td_journal_decisions) ou de 009 (liste des motifs) : REJOUER 113.
--   (2) Après un rejeu de 007 (droits) : rejouer 113 (ses « revoke » reprennent ce que 007 redonne).
--   (3) Retour arrière : scripts/113-revenir.sql (aucune ligne effacée ; la colonne et les lignes déjà écrites restent).
-- Absent chez les clients : functions-plateforme/src/ n'a pas de dossier base/ (la porte des achats n'y existe pas) ; ligne dans .github/A-FAIRE.md.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.factures_etat_ia') is null or to_regclass('public.factures_cases_ia') is null
     or to_regprocedure('public.decider_facture(uuid, text, uuid, uuid, text, jsonb, text, uuid)') is null
     or to_regprocedure('public.iban_faux_ailleurs(text, text)') is null or to_regprocedure('public.liste_motifs_decision()') is null
     or to_regclass('public.v_td_factures') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '113 demande les migrations 009 (motifs), 041 (decider_facture), 104 (état des factures) et les rôles robot_courrier (054) et robot_lecture (058)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La table des décisions
-- 1.1 Les motifs (009) : la liste reçoit les trois motifs neufs du rejet (« doublon » y est déjà). Même ordre qu'avant, ajouts à la fin.
create or replace function public.liste_motifs_decision() returns text[]
language sql immutable parallel safe as $$
  select array['non_precise', 'doublon', 'montant_errone', 'pas_pour_nous', 'illisible', 'deja_payee', 'verifie_aupres_du_fournisseur',
               'erreur_de_decision', 'nouveau_scan', 'autre',
               'fraude', 'erreur', 'pas_une_facture']::text[]   -- 113
$$;
revoke all on function public.liste_motifs_decision() from public;
grant execute on function public.liste_motifs_decision() to porte, robot_reflets, indicateurs;

-- 1.2 La colonne neuve : l'original d'un doublon (même espace : clé étrangère sur l'identité des factures).
alter table public.factures_decisions add column if not exists original_id uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.factures_decisions'::regclass and conname = 'factures_decisions_original_fk') then
    alter table public.factures_decisions add constraint factures_decisions_original_fk
      foreign key (espace_id, original_id) references public.factures_identite (espace_id, id);
  end if;
end $$;
create index if not exists factures_decisions_original_idx on public.factures_decisions (espace_id, original_id) where original_id is not null;
comment on column public.factures_decisions.original_id is 'La facture dont celle-ci est le doublon (motif « doublon » d''un rejet) : envoyée par l''écran, vérifiée par la base, jamais cherchée par elle.';

-- 1.3 Les contraintes (posées par l'outil de 009 : « not valid » puis validées ; une ligne d'avant qui ne les respecte pas : elles valent pour les nouvelles lignes).
-- La contrainte d'origine (004, nom donné par PostgreSQL) est remplacée par une contrainte nommée.
alter table public.factures_decisions drop constraint if exists factures_decisions_decision_check;
select public.poser_contrainte_liste('factures_decisions', 'factures_decisions_decision_liste',
  'decision = any (array[''accepter'', ''refuser'', ''rouverte'', ''rejet_annule''])');
select public.poser_contrainte_liste('factures_decisions', 'factures_decisions_motif_type_liste', 'motif_type = any (public.liste_motifs_decision())');
select public.poser_contrainte_liste('factures_decisions', 'factures_decisions_motif_rejet',
  'motif_type <> all (array[''fraude'', ''erreur'', ''pas_une_facture'', ''doublon'']) or decision = ''refuser''');
select public.poser_contrainte_liste('factures_decisions', 'factures_decisions_original',
  'original_id is null or (decision = ''refuser'' and motif_type = ''doublon'' and original_id <> facture_id)');
select public.poser_contrainte_liste('factures_decisions', 'factures_decisions_ancien_statut',
  'decision = ''rouverte'' or (decision = ''refuser'' and (ancien_statut is null or ancien_statut = ''acceptee'')) '
  || 'or (decision = ''rejet_annule'' and ancien_statut = ''refusee'') or (decision = ''accepter'' and ancien_statut is null)');
select public.poser_contrainte_liste('factures_decisions', 'factures_decisions_rejet_annule_motive',
  'decision <> ''rejet_annule'' or char_length(btrim(coalesce(motif, ''''))) between 3 and 500');

-- ------------------------------------------------------------------ 2. Le cadenas des décisions (copie de 004 ; lignes « 113 »)
create or replace function public.factures_decisions_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_statut public.statut_facture; v_ag uuid; v_actif boolean; v_ch uuid; v_ch_statut public.statut_chantier; v_ch_archive boolean;
begin
  perform 1 from public.factures_identite where id = new.facture_id for update;
  v_statut := public.statut_de_facture(new.facture_id);
  if new.decision in ('accepter', 'refuser') then
    if v_statut <> 'a_valider'
       -- 113 : le rejet d'une facture dont l'agence est choisie, seulement par rejeter_facture (marque de transaction = cette facture).
       and not (new.decision = 'refuser' and v_statut = 'acceptee'
                and coalesce(nullif(current_setting('app.rejet_interne', true), ''), '') = new.facture_id::text) then
      raise exception 'Facture déjà décidée : la réouverture passe par rouvrir_facture' using errcode = 'P0001', detail = 'facture_decidee_figee';
    end if;
    if new.decide_par_id is null then
      raise exception 'Décision refusée : identifiant du décideur manquant' using errcode = 'P0001', detail = 'decideur_manquant';
    end if;
  elsif new.decision = 'rejet_annule' then
    -- 113 : on n'annule que le rejet d'une facture rejetée (jamais sur une facture dont l'agence est choisie, ni sur une « à valider »).
    if v_statut <> 'refusee' then
      raise exception 'Annulation refusée : la facture n''est pas rejetée' using errcode = 'P0001', detail = 'facture_non_rejetee';
    end if;
  elsif v_statut = 'a_valider' then
    raise exception 'Réouverture refusée : la facture n''est pas encore décidée' using errcode = 'P0001', detail = 'facture_non_decidee';
  end if;
  if new.decision = 'accepter' then
    select i.etablissement_id, i.chantier_id into v_ag, v_ch from public.factures_identite i where i.id = new.facture_id;
    if v_ch is not null then
      select c.statut, c.archive into v_ch_statut, v_ch_archive from public.chantiers c where c.id = v_ch for share;
      if v_ch_statut = 'termine' then
        raise exception 'Acceptation refusée : le chantier est terminé' using errcode = 'P0001', detail = 'chantier_termine';
      elsif v_ch_statut = 'suspendu' then
        raise exception 'Acceptation refusée : le chantier est suspendu' using errcode = 'P0001', detail = 'chantier_suspendu';
      end if;
      if v_ch_archive then
        raise exception 'Acceptation refusée : le chantier est archivé' using errcode = 'P0001', detail = 'chantier_archive';
      end if;
    end if;
    if v_ag is null then
      raise exception 'Acceptation refusée : choisissez l''agence du fournisseur (agence obligatoire)' using errcode = 'P0001', detail = 'agence_obligatoire';
    end if;
    select e.actif into v_actif from public.etablissements_fournisseur e where e.id = v_ag;
    if v_actif is not true then
      raise exception 'Acceptation refusée : cette agence est désactivée' using errcode = 'P0001', detail = 'agence_inactive';
    end if;
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ 3. Rejeter une facture
-- Le libellé d'un motif (le texte écrit dans motif_refus, que toutes les listes savent déjà lire).
create or replace function public.libelle_motif_rejet(p_motif_type text) returns text
language sql immutable parallel safe
set search_path = public, pg_temp as $$
  select case p_motif_type when 'fraude' then 'Fraude' when 'erreur' then 'Erreur' when 'pas_une_facture' then 'Ce n''est pas une facture' when 'doublon' then 'Doublon' end
$$;

create or replace function public.rejeter_facture(p_facture_id uuid, p_motif_type text, p_phrase text, p_original_id uuid, p_ancien_statut_vu text,
                                                  p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := btrim(coalesce(p_qui, ''));
  v_qui_id uuid;
  v_phrase text := btrim(coalesce(p_phrase, ''));
  v_statut public.statut_facture;
  v_suivis integer;
begin
  if char_length(v_qui) = 0 then
    raise exception 'Rejet : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  v_qui_id := coalesce(p_qui_id, public.personne_id(v_qui));
  if p_motif_type is null or p_motif_type not in ('fraude', 'erreur', 'pas_une_facture', 'doublon') then
    raise exception 'Rejet : motif inconnu (fraude, erreur, pas_une_facture ou doublon)' using errcode = 'P0001', detail = 'motif_inconnu';
  end if;
  if p_motif_type in ('fraude', 'erreur') and char_length(v_phrase) < 3 then
    raise exception 'Rejet : pour ce motif, une phrase est obligatoire (3 à 500 caractères)' using errcode = 'P0001', detail = 'motif_obligatoire';
  end if;
  if char_length(v_phrase) > 500 or char_length(v_phrase) between 1 and 2 then
    raise exception 'Rejet : la phrase fait 3 à 500 caractères' using errcode = 'P0001', detail = 'phrase_invalide';
  end if;

  perform 1 from public.factures_identite where id = p_facture_id for update;
  if not found then
    raise exception 'Facture introuvable : %', p_facture_id using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  v_statut := public.statut_de_facture(p_facture_id);
  if v_statut = 'refusee' then
    raise exception 'Cette facture est déjà rejetée' using errcode = 'P0001', detail = 'deja_rejetee';
  end if;
  if p_ancien_statut_vu is null or p_ancien_statut_vu is distinct from v_statut::text then
    raise exception 'Cette facture vient de changer' using errcode = 'P0001', detail = 'a_change';
  end if;
  -- L'original d'un doublon : envoyé par l'écran (contrôle « Doublon ») ; la base VÉRIFIE seulement (même espace : la sécurité par ligne le cache sinon).
  if p_original_id is not null then
    if p_motif_type <> 'doublon' or p_original_id = p_facture_id
       or not exists (select 1 from public.factures_identite o where o.id = p_original_id)
       or public.statut_de_facture(p_original_id) = 'refusee' then
      raise exception 'Rejet : la facture d''origine du doublon n''est pas valable' using errcode = 'P0001', detail = 'original_invalide';
    end if;
  end if;

  -- UNE ligne « refuser » ; la marque permet au cadenas de passer sur une facture dont l'agence est choisie, pour CETTE facture et cette transaction.
  if v_statut = 'acceptee' then perform set_config('app.rejet_interne', p_facture_id::text, true); end if;
  insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif_refus, motif_type, original_id, ancien_statut)
  values (p_facture_id, 'refuser', v_qui, v_qui_id,
          public.libelle_motif_rejet(p_motif_type) || case when char_length(v_phrase) > 0 then ' : ' || v_phrase else '' end,
          p_motif_type, p_original_id, case when v_statut = 'acceptee' then 'acceptee' end);
  perform set_config('app.rejet_interne', '', true);

  -- Ce qui reste en cours (rien n'est supprimé) : contestations de la facture, décisions de hausse ou « À négocier » en cours sur les articles de ses lignes.
  select (select count(*) from public.contestations c where c.facture_id = p_facture_id)
       + (select count(distinct h.id) from public.decisions_hausses h
           where h.archive_le is null
             and h.article_fournisseur_id in (select a.article_fournisseur_id from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id
                                               where l.facture_id = p_facture_id and a.archive_le is null and l.archive_le is null))
    into v_suivis;
  return jsonb_build_object('statut', 'refusee', 'ancien_statut', v_statut::text, 'suivis_en_cours', coalesce(v_suivis, 0));
end $$;

-- ------------------------------------------------------------------ 4. Annuler le rejet
create or replace function public.annuler_rejet_facture(p_facture_id uuid, p_phrase text, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := btrim(coalesce(p_qui, ''));
  v_qui_id uuid;
  v_phrase text := btrim(coalesce(p_phrase, ''));
  v_statut public.statut_facture;
  v_rejet public.factures_decisions%rowtype;
  v_acc public.factures_decisions%rowtype;
  v_iban text; v_siren text; v_ch uuid; v_ag uuid;
  v_n integer;
  v_etat text; v_detail text;
begin
  if char_length(v_qui) = 0 then
    raise exception 'Annulation : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  -- La ligne « accepter » remise exige le décideur (cadenas de 004) : jamais nul.
  v_qui_id := coalesce(p_qui_id, public.personne_id(v_qui));
  if v_qui_id is null then
    raise exception 'Annulation refusée : identifiant de la personne manquant' using errcode = 'P0001', detail = 'decideur_manquant';
  end if;
  if char_length(v_phrase) < 3 or char_length(v_phrase) > 500 then
    raise exception 'Annulation : dis pourquoi (3 à 500 caractères)' using errcode = 'P0001', detail = 'motif_obligatoire';
  end if;

  perform 1 from public.factures_identite where id = p_facture_id for update;
  if not found then
    raise exception 'Facture introuvable : %', p_facture_id using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  v_statut := public.statut_de_facture(p_facture_id);
  if v_statut <> 'refusee' then
    raise exception 'Cette facture n''est pas rejetée' using errcode = 'P0001', detail = 'facture_non_rejetee';
  end if;
  select d.* into v_rejet from public.factures_decisions d where d.facture_id = p_facture_id order by d.rang desc limit 1;

  insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif, ancien_statut)
  values (p_facture_id, 'rejet_annule', v_qui, v_qui_id, v_phrase, 'refusee');

  if v_rejet.ancien_statut is distinct from 'acceptee' then
    return jsonb_build_object('retour', 'a_traiter', 'raison', null);
  end if;

  -- La facture avait son agence choisie : remise « agence choisie » par la règle de l'acceptation (déclencheur de la vue factures), avec ce que la dernière
  -- acceptation portait. TOUT refus (point de reprise) : elle reste « à traiter ».
  select d.* into v_acc from public.factures_decisions d where d.facture_id = p_facture_id and d.decision = 'accepter' and d.rang < v_rejet.rang
   order by d.rang desc limit 1;
  begin
    -- Même règle que decider_facture (041), RECOPIÉE : un IBAN déclaré faux pour un autre fournisseur demande l'avertissement « iban-partage » rouge déjà accepté.
    -- La PR D (115) devra corriger aussi cet exemplaire (voir l'en-tête).
    select f.iban_normalise, f.fournisseur_siren into v_iban, v_siren from public.factures f where f.id = p_facture_id;
    if v_iban is not null and public.iban_faux_ailleurs(v_iban, v_siren)
       and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(v_acc.alertes_a_la_decision) = 'array' then v_acc.alertes_a_la_decision else '[]'::jsonb end) x
                        where x ->> 'code' = 'iban-partage' and x ->> 'niveau' = 'rouge') then
      raise exception 'Cet IBAN a été déclaré faux pour un autre fournisseur' using errcode = 'P0001', detail = 'iban_faux_ailleurs_non_confirme';
    end if;
    select i.chantier_id, i.etablissement_id into v_ch, v_ag from public.factures_identite i where i.id = p_facture_id;
    update public.factures set
      statut = 'acceptee', motif_refus = null, decide_par = v_qui, decide_par_id = v_qui_id,
      chantier_id = v_ch, etablissement_id = v_ag,
      acceptee_malgre_alerte = coalesce(v_acc.acceptee_malgre_alerte, false),
      alertes_a_la_decision = case when coalesce(v_acc.acceptee_malgre_alerte, false) then v_acc.alertes_a_la_decision end,
      motif_acceptation = case when coalesce(v_acc.acceptee_malgre_alerte, false) then v_acc.motif_acceptation end
     where id = p_facture_id and statut = 'a_valider';
    get diagnostics v_n = row_count;
    if v_n <> 1 then
      raise exception 'Remise impossible' using errcode = 'P0001', detail = 'remise_impossible';
    end if;
  exception when others then
    get stacked diagnostics v_etat = returned_sqlstate, v_detail = pg_exception_detail;
    -- Interblocage, annulation, délai dépassé, verrou indisponible : rendus tels quels (l'appelant recommence) ; jamais avalés.
    if v_etat in ('40001', '40P01', '57014', '55P03', '25P02') then raise; end if;
    return jsonb_build_object('retour', 'a_traiter',
      'raison', case when v_etat = '23505' then 'doublon_deja_acceptee'
                     when v_etat = 'P0001' and coalesce(v_detail, '') ~ '^[a-z_]{1,60}$' then v_detail
                     else 'refus_base' end);
  end;
  return jsonb_build_object('retour', 'acceptee', 'raison', null);
end $$;

-- ------------------------------------------------------------------ 5. La vue des rejets (calcul simple)
-- r = les factures dont la DERNIÈRE décision est un rejet ; une rangée par facture rejetée, plus une par facture désignée comme original (colonnes du rejet vides).
create or replace view public.factures_rejets with (security_invoker = true) as
with r as (
  select i.id as facture_id, d.motif_type, d.motif_refus, d.original_id, d.decide_le, d.decide_par, d.ancien_statut
    from public.factures_identite i
    join lateral (select d0.decision, d0.motif_type, d0.motif_refus, d0.original_id, d0.decide_le, d0.decide_par, d0.ancien_statut
                    from public.factures_decisions d0 where d0.facture_id = i.id order by d0.rang desc limit 1) d on true
   where d.decision = 'refuser'
)
select k.facture_id,
       r.motif_type, r.motif_refus, r.original_id,
       o.numero as original_numero,
       r.decide_le as rejetee_le, r.decide_par as rejetee_par, r.ancien_statut,
       coalesce((select array_agg(r2.facture_id order by r2.facture_id) from r r2 where r2.original_id = k.facture_id), array[]::uuid[]) as original_de
  from (select r0.facture_id from r r0 union select r1.original_id from r r1 where r1.original_id is not null) k
  left join r on r.facture_id = k.facture_id
  left join lateral (select f.numero from public.factures f where f.id = r.original_id) o on true;
comment on view public.factures_rejets is 'Par facture rejetée : motif (fraude, erreur, pas_une_facture, doublon ; les anciens refus gardent leur type), phrase, original d''un doublon et son numéro, date et auteur du rejet. Pour une facture désignée comme original : original_de (les factures rejetées qui la désignent).';

-- ------------------------------------------------------------------ 6. Les libellés du journal
-- 004, mot pour mot ; seule la phrase d'un « rejet_annule » est ajoutée (comme celle d'un « rouverte »).
create or replace view public.journal_decisions with (security_invoker = true) as
select d.id, d.facture_id, d.decision, d.decide_par, d.decide_le,
       case when d.decision = 'refuser' then d.motif_refus
            when d.decision = 'accepter' and d.acceptee_malgre_alerte then d.motif_acceptation
            when d.decision in ('rouverte', 'rejet_annule') then d.motif   -- 113
            else null end as motif,
       case when d.acceptee_malgre_alerte then d.alertes_a_la_decision else null end as alertes,
       d.acceptee_malgre_alerte, d.decide_par_id, d.ancien_statut
from public.factures_decisions d;

-- 006, mot pour mot ; une branche ajoutée.
create or replace view public.v_td_journal_decisions WITH (security_invoker='true') AS
 SELECT jd.id AS journal_id,
    jd.facture_id,
    jd.decide_le,
    f.fournisseur,
    f.numero,
    jd.decision,
        CASE jd.decision
            WHEN 'accepter'::text THEN 'Acceptée'::text
            WHEN 'refuser'::text THEN 'Refusée'::text
            WHEN 'rouverte'::text THEN 'Rouverte'::text
            WHEN 'rejet_annule'::text THEN 'Rejet annulé'::text  -- 113
            ELSE jd.decision
        END AS decision_fr,
        CASE
            WHEN (jsonb_typeof(jd.alertes) = 'array'::text) THEN jsonb_array_length(jd.alertes)
            ELSE 0
        END AS nb_alertes,
    jd.acceptee_malgre_alerte,
    jd.motif,
    jd.decide_par
   FROM (public.journal_decisions jd
     JOIN public.v_td_factures f ON ((f.facture_id = jd.facture_id)));

-- ------------------------------------------------------------------ 7. Les droits (modèle 104 : 007 redonne tout ; ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.factures_rejets from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.factures_rejets to porte;
do $$
declare f text;
begin
  foreach f in array array['rejeter_facture(uuid, text, text, uuid, text, text, uuid)', 'annuler_rejet_facture(uuid, text, text, uuid)', 'libelle_motif_rejet(text)'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 8. Le registre, le mode d'emploi (la colonne neuve), puis la copie dans chaque espace (050)
select public.structure_debut();
update public.registre_tables set explication = 'Les décisions (accepter, refuser, rouvrir, annuler un rejet), en ajout seul : la dernière fait le statut.'
 where nom_table = 'factures_decisions';
select public.remplir_mode_emploi();
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
select public.preparer_espaces();
