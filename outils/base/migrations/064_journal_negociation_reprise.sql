-- 064 : REPRISE de l'existant dans le journal des négociations (063). Étape SÉPARÉE : elle écrit des lignes à partir de données déjà là.
-- Installée sur la base de test et la base réelle de l'espace pilote le 07/12/2026. Après 063, avec le compte propriétaire des tables, en une transaction, répétition à blanc et sauvegarde avant.
--
-- Ce qui est repris, avec les DATES et les AUTEURS d'origine (colonne reprise = vrai) :
--   - une ligne « contact » par décision dont contacte_le est rempli (décisions archivées comprises) ;
--   - une ligne « suivi » par note de suivi encore sur la décision (note_suivi) ;
--   - une ligne « resultat » par ligne de resultats_decisions, archives comprises.
-- PAS repris : les notes de suivi déjà REMPLACÉES (elles restent dans journal_modifications), ni les relances d'avant 063 (la base ne les a jamais notées).
-- Rien d'existant n'est modifié. Rejouable : un événement déjà au journal (repris, ou écrit par une porte au même instant) n'est pas doublé.
-- Retour arrière : le journal est en ajout seul, les lignes reprises restent (ou : restaurer la sauvegarde prise juste avant).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.journal_negociation') is null then
    raise exception '064 demande la migration 063 (journal_negociation)';
  end if;
end $$;

-- La sécurité par ligne forcée vaut aussi pour le propriétaire : un espace à la fois (modèle 050), l'espace copié de la décision.
do $$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), '');
begin
  perform set_config('lock_timeout', '5s', true);
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    perform set_config('app.journal_negociation_reprise', 'oui', true);

    insert into public.journal_negociation (espace_id, decision_id, article_fournisseur_id, type, ecrit_le, auteur, auteur_id)
    select d.espace_id, d.id, d.article_fournisseur_id, 'contact', d.contacte_le, d.contacte_par, d.contacte_par_id
      from public.decisions_hausses d
     where d.contacte_le is not null and d.contacte_par is not null
       and not exists (select 1 from public.journal_negociation j where j.decision_id = d.id and j.type = 'contact' and j.ecrit_le = d.contacte_le)
     order by d.contacte_le, d.id
    on conflict (espace_id, type, (coalesce(resultat_id, decision_id)), ecrit_le) where reprise do nothing;

    insert into public.journal_negociation (espace_id, decision_id, article_fournisseur_id, type, ecrit_le, auteur, auteur_id, texte)
    select d.espace_id, d.id, d.article_fournisseur_id, 'suivi', d.note_suivi_le, d.note_suivi_par, d.note_suivi_par_id, d.note_suivi
      from public.decisions_hausses d
     where d.note_suivi is not null and d.note_suivi_le is not null and d.note_suivi_par is not null
       and not exists (select 1 from public.journal_negociation j where j.decision_id = d.id and j.type = 'suivi' and j.ecrit_le = d.note_suivi_le)
     order by d.note_suivi_le, d.id
    on conflict (espace_id, type, (coalesce(resultat_id, decision_id)), ecrit_le) where reprise do nothing;

    insert into public.journal_negociation (espace_id, decision_id, article_fournisseur_id, resultat_id, type, ecrit_le, auteur, auteur_id, texte)
    select r.espace_id, r.decision_id, d.article_fournisseur_id, r.id, 'resultat', r.saisi_le, r.saisi_par, r.saisi_par_id, r.note
      from public.resultats_decisions r
      join public.decisions_hausses d on d.id = r.decision_id
     where not exists (select 1 from public.journal_negociation j where j.resultat_id = r.id)
     order by r.saisi_le, r.id
    on conflict (espace_id, type, (coalesce(resultat_id, decision_id)), ecrit_le) where reprise do nothing;

    perform set_config('app.journal_negociation_reprise', '', true);
  end loop;
  perform set_config('app.espace_id', v_avant, true);
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
