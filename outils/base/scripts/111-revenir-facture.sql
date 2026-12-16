-- 111 : RETOUR ARRIÈRE POUR UNE FACTURE après une relecture d'identité (pas une migration ; jamais lancé par le serveur). Pour l'orchestrateur, avec le rôle d'administration, avec l'accord de Jérôme.
-- Usage : psql -X -1 -v ON_ERROR_STOP=1 -v espace="<identifiant de l'espace>" -v facture="<uuid de la fiche>" -f 111-revenir-facture.sql
-- Ce que ça fait, SANS RIEN EFFACER (les scans sont en ajout seul) : remet PAR-DESSUS un scan « reprise:relecture-identite », copie du scan qui était affiché avant la relecture d'identité
-- (lu dans `extraction #>> '{relecture_identite,scan}'`) ; la fiche se recale par le déclencheur existant (004, 074) : son SIREN redevient vide. Une ligne de journal.
-- Refuse (erreur : tout est annulé, `-1`) si la fiche n'a pas de scan « relecture:identite », si son DERNIER scan n'est pas ce scan (une lecture plus récente ne s'écrase pas), si elle est
-- décidée, archivée ou corrigée à la main, ou si son SIREN n'est pas redevenu vide après l'ajout. Le scan « reprise:… » passe le cadenas par la branche des membres de robot_reflets (comme 089) :
-- le compte d'administration qui lance ce script DOIT être membre de robot_reflets.
-- Retour d'un LOT entier (les lignes « ecrite » du rapport du lot ; un id par ligne dans <fichier>) :
--   while read f; do psql -X -1 -v ON_ERROR_STOP=1 -v espace="<espace>" -v facture="$f" -f outils/base/scripts/111-revenir-facture.sql || echo "$f : non remise"; done < <fichier>
-- Testé par outils/base/tests/111_relecture_identite.sql.
select set_config('retour.facture', :'facture', true), set_config('app.espace_id', :'espace', true), set_config('app.utilisateur', 'migration', true), set_config('app.par_ou', 'migration', true);
create temp table retour_identite on commit drop as
select s.id as identite_id, s.facture_id, (s.extraction #>> '{relecture_identite,scan}')::uuid as precedent_id,
       (select count(*) from public.factures_scans r where r.facture_id = s.facture_id and r.source_nom = 'reprise:relecture-identite') + 1 as n
  from public.factures_scans s
 where s.facture_id = :'facture'::uuid and s.source_nom = 'relecture:identite' order by s.rang desc limit 1;
do $$
declare v_r record; v_reprise uuid;
begin
  -- Tout dans UN bloc : au premier refus, rien n'est écrit et le message d'erreur est le dernier (lu par le test).
  select * into v_r from retour_identite;
  if v_r.identite_id is null or v_r.precedent_id is null then raise exception 'Aucune relecture d''identité à défaire sur cette fiche'; end if;
  if (select s.id from public.factures_scans s where s.facture_id = v_r.facture_id order by s.rang desc limit 1) is distinct from v_r.identite_id then
    raise exception 'Une lecture plus récente que la relecture d''identité existe : rien n''est remis';
  end if;
  if public.statut_de_facture(v_r.facture_id) <> 'a_valider' or public.facture_a_corrections_en_vigueur(v_r.facture_id)
     or exists (select 1 from public.factures_identite i where i.id = v_r.facture_id and i.archive_le is not null) then
    raise exception 'La fiche est décidée, archivée ou corrigée à la main : rien n''est remis';
  end if;
  if not exists (select 1 from public.factures_scans s where s.id = v_r.precedent_id and s.facture_id = v_r.facture_id) then
    raise exception 'Le scan d''avant la relecture d''identité est introuvable : rien n''est remis';
  end if;
  insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero, date_facture,
                                     montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur)
  select 'reprise:relecture-identite', s.facture_id || '/retour-identite-' || v_r.n, s.facture_id, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path,
         s.fournisseur, s.numero, s.date_facture, s.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction, s.extraction_erreur
    from public.factures_scans s where s.id = v_r.precedent_id
  returning id into v_reprise;
  if (select i.fournisseur_siren from public.factures_identite i where i.id = v_r.facture_id) is not null then
    raise exception 'Le SIREN de la fiche n''est pas redevenu vide : rien n''est remis';
  end if;
  perform public.journaliser_modification('factures_scans', v_reprise, 'creation', 'migration', null, null,
    jsonb_build_object('retour_relecture_identite_de', v_r.facture_id, 'scan_relecture', v_r.identite_id));
end $$;
