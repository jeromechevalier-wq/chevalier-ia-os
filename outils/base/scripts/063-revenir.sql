-- 063 : RETOUR ARRIÈRE. Remet les trois portes À L'IDENTIQUE (noter_contact_decision et noter_resultat_decision de 052, noter_suivi_decision de 053 : mot pour mot, elles
-- n'écrivent plus le journal), retire la vue v_journal_negociation et le droit d'ajout de la porte. Ce n'est PAS une migration (joué par le test 65, et en tête des tests
-- 45 à 50, 52, 53 et 54, AVANT 060-revenir).
-- GARDÉ exprès : la table journal_negociation, sa garde et TOUTES ses lignes (rien n'est écrit ni effacé).
-- ORDRE : CE fichier d'abord, puis 060-revenir, 053-revenir, 052-revenir. Pour réinstaller : migrations/063_journal_negociation.sql (puis 064, qui reprend le premier contact, la dernière note et les résultats pas encore au journal,
-- ceux écrits pendant le retour arrière compris ; les notes remplacées entre-temps et les relances ne sont pas reprises).
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction (set local lock_timeout = '5s'). Rejouable.
-- Chaque porte n'est remise que si elle existe (rien n'est recréé après un retour arrière de 052 ou 053).

select to_regprocedure('public.noter_contact_decision(uuid, text, uuid)') is not null as r063_contact \gset
\if :r063_contact
create or replace function public.noter_contact_decision(p_decision_id uuid, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_d public.decisions_hausses%rowtype;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Contact avec le fournisseur : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('resultat:' || public.espace_obligatoire() || ':' || coalesce(p_decision_id::text, ''), 0));
  select d.* into v_d from public.decisions_hausses d where d.id = p_decision_id for update;
  if not found then
    raise exception 'Décision introuvable' using errcode = 'P0001', detail = 'decision_introuvable';
  end if;
  if v_d.archive_le is not null then
    raise exception 'La décision sur cet article a changé entre-temps' using errcode = 'P0001', detail = 'decision_changee';
  end if;
  if v_d.decision <> 'a_negocier' then
    raise exception 'Cet article n''est pas « À négocier »' using errcode = 'P0001', detail = 'pas_a_negocier';
  end if;
  if v_d.contacte_le is not null
     or exists (select 1 from public.resultats_decisions r where r.decision_id = v_d.id and r.archive_le is null) then
    return v_d.id;   -- déjà contactée, ou résultat déjà noté : rien d'écrit
  end if;
  perform set_config('app.contact_hausse', v_d.id::text, true);
  update public.decisions_hausses set contacte_le = now(), contacte_par = btrim(p_qui), contacte_par_id = p_qui_id where id = v_d.id;
  perform set_config('app.contact_hausse', '', true);
  perform public.journaliser_modification('decisions_hausses', v_d.id, 'modification', p_qui, p_qui_id, to_jsonb(v_d),
    jsonb_build_object('raison', 'fournisseur contacté'));
  return v_d.id;
end $$;
\endif

select to_regprocedure('public.noter_suivi_decision(uuid, text, text, uuid)') is not null as r063_suivi \gset
\if :r063_suivi
create or replace function public.noter_suivi_decision(p_decision_id uuid, p_note text, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_d public.decisions_hausses%rowtype; v_note text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Note de suivi : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  v_note := btrim(coalesce(p_note, ''), E' \t\r\n');   -- espaces, tabulations et retours à la ligne autour de la note : jamais gardés
  if char_length(v_note) = 0 then
    raise exception 'Note de suivi : écris une note' using errcode = 'P0001', detail = 'note_vide';
  end if;
  if char_length(v_note) > 20000 then
    raise exception 'Note de suivi : 20 000 caractères au plus' using errcode = 'P0001', detail = 'note_trop_longue';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('resultat:' || public.espace_obligatoire() || ':' || coalesce(p_decision_id::text, ''), 0));
  select d.* into v_d from public.decisions_hausses d where d.id = p_decision_id for update;
  if not found then
    raise exception 'Décision introuvable' using errcode = 'P0001', detail = 'decision_introuvable';
  end if;
  if v_d.archive_le is not null then
    raise exception 'La décision sur cet article a changé entre-temps' using errcode = 'P0001', detail = 'decision_changee';
  end if;
  if v_d.decision <> 'a_negocier' then
    raise exception 'Cet article n''est pas « À négocier »' using errcode = 'P0001', detail = 'pas_a_negocier';
  end if;
  if exists (select 1 from public.resultats_decisions r where r.decision_id = v_d.id and r.archive_le is null) then
    raise exception 'Un résultat a déjà été noté sur cette ligne' using errcode = 'P0001', detail = 'resultat_deja_note';
  end if;
  if v_d.note_suivi is not distinct from v_note then
    return v_d.id;   -- même note (double clic) : rien d'écrit
  end if;
  perform set_config('app.suivi_hausse', v_d.id::text, true);
  update public.decisions_hausses set note_suivi = v_note, note_suivi_le = now(), note_suivi_par = btrim(p_qui), note_suivi_par_id = p_qui_id where id = v_d.id;
  perform set_config('app.suivi_hausse', '', true);
  perform public.journaliser_modification('decisions_hausses', v_d.id, 'modification', p_qui, p_qui_id, to_jsonb(v_d),
    jsonb_build_object('raison', 'note de suivi', 'note_longueur', char_length(v_note)));
  return v_d.id;
end $$;
\endif

select to_regprocedure('public.noter_resultat_decision(uuid, text, numeric, date, text, text, uuid, numeric)') is not null as r063_resultat \gset
\if :r063_resultat
create or replace function public.noter_resultat_decision(p_decision_id uuid, p_resultat text, p_prix_obtenu numeric, p_date_fin date, p_note text,
                                                          p_qui text, p_qui_id uuid default null, p_somme_remboursee numeric default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_d public.decisions_hausses%rowtype; v_r public.resultats_decisions%rowtype; v_trouve boolean; v_id uuid; v_note text;
  v_prix_moyen numeric; v_mois numeric; v_somme numeric;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Résultat d''une négociation : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_resultat is null or not (p_resultat = any (public.liste_resultats_decision())) then
    raise exception 'Résultat inconnu (Accord obtenu, ou Le fournisseur refuse)' using errcode = 'P0001', detail = 'resultat_inconnu';
  end if;
  -- Deux résultats de la même décision passent l'un après l'autre (le même verrou que noter_contact_decision).
  perform pg_advisory_xact_lock(hashtextextended('resultat:' || public.espace_obligatoire() || ':' || coalesce(p_decision_id::text, ''), 0));
  -- « for key share » : pendant qu'on note, la décision ne peut pas être supprimée ni sa clé changée (son archivage, lui, passe : il est vu juste après).
  select d.* into v_d from public.decisions_hausses d where d.id = p_decision_id for key share;
  if not found then
    raise exception 'Décision introuvable' using errcode = 'P0001', detail = 'decision_introuvable';
  end if;
  if v_d.archive_le is not null then
    raise exception 'La décision sur cet article a changé entre-temps' using errcode = 'P0001', detail = 'decision_changee';
  end if;
  if v_d.decision <> 'a_negocier' then
    raise exception 'Cet article n''est pas « À négocier »' using errcode = 'P0001', detail = 'pas_a_negocier';
  end if;
  if p_somme_remboursee is not null and p_somme_remboursee < 0 then
    raise exception 'La somme remboursée ne peut pas être négative' using errcode = 'P0001', detail = 'somme_negative';
  end if;
  v_somme := nullif(round(p_somme_remboursee, 2), 0);
  if p_resultat = 'obtenu' then
    if p_prix_obtenu is null or p_prix_obtenu <= 0 then
      raise exception 'Le prix convenu est obligatoire (le prix de référence si rien ne change)' using errcode = 'P0001', detail = 'prix_manquant';
    end if;
  elsif p_prix_obtenu is not null or p_date_fin is not null or v_somme is not null then
    raise exception 'Le fournisseur refuse : ni prix convenu, ni date de fin, ni somme remboursée' using errcode = 'P0001', detail = 'prix_inutile';
  end if;
  v_note := case when char_length(btrim(coalesce(p_note, ''))) = 0 then null else p_note end;
  select r.* into v_r from public.resultats_decisions r where r.decision_id = p_decision_id and r.archive_le is null for update;
  v_trouve := found;
  if v_trouve and v_r.resultat = p_resultat and round(v_r.prix_obtenu, 4) is not distinct from round(p_prix_obtenu, 4)
     and v_r.date_fin is not distinct from p_date_fin and v_r.note is not distinct from v_note
     and round(v_r.somme_remboursee, 2) is not distinct from v_somme then
    return v_r.id;   -- double clic : rien d'écrit
  end if;
  -- Le prix moyen et les mois couverts du jour (copiés, jamais recalculés ensuite).
  select round(c.montant_periode / nullif(c.quantite_periode, 0), 4) into v_prix_moyen
    from public.v_hausses_cartes c where c.article_fournisseur_id = v_d.article_fournisseur_id;
  select max(s.mois_couverts) into v_mois from public.v_hausses_calcul_surcout s;
  if v_trouve then
    perform set_config('app.archivage_resultat', v_r.id::text, true);
    update public.resultats_decisions set archive_le = now() where id = v_r.id;
    perform set_config('app.archivage_resultat', '', true);
    perform public.journaliser_modification('resultats_decisions', v_r.id, 'archiver', p_qui, p_qui_id,
      (to_jsonb(v_r) - 'note') || jsonb_build_object('note_longueur', char_length(coalesce(v_r.note, ''))),
      jsonb_build_object('raison', 'nouveau résultat'));
  end if;
  perform set_config('app.resultat_par_fonction', 'oui', true);
  insert into public.resultats_decisions (decision_id, resultat, prix_obtenu, date_fin, note, somme_remboursee, prix_avant, date_avant, prix_moyen_avant,
                                          mois_couverts_avant, saisi_par, saisi_par_id, remplace_id)
  values (p_decision_id, p_resultat, p_prix_obtenu, p_date_fin, v_note, v_somme, v_d.prix_decision, v_d.date_vue, nullif(v_prix_moyen, 0), v_mois,
          btrim(p_qui), p_qui_id, case when v_trouve then v_r.id end)
  returning id into v_id;
  perform set_config('app.resultat_par_fonction', '', true);
  perform public.journaliser_modification('resultats_decisions', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('decision_id', p_decision_id, 'resultat', p_resultat, 'prix_obtenu', p_prix_obtenu, 'date_fin', p_date_fin, 'somme_remboursee', v_somme,
                       'prix_avant', v_d.prix_decision, 'prix_moyen_avant', nullif(v_prix_moyen, 0), 'note_longueur', char_length(coalesce(v_note, '')),
                       'remplace_id', case when v_trouve then v_r.id end));
  return v_id;
end $$;
\endif

drop view if exists public.v_journal_negociation;
do $$ begin
  if to_regclass('public.journal_negociation') is not null then
    revoke insert on public.journal_negociation from porte;
  end if;
end $$;
