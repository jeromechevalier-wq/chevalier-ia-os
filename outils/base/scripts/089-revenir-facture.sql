-- 089 : RETOUR ARRIÈRE POUR UNE FACTURE après une relecture à fond (pas une migration ; jamais lancé par le serveur). Pour l'orchestrateur, avec le rôle d'administration, avec l'accord de Jérôme.
-- Usage : psql -X -1 -v ON_ERROR_STOP=1 -v espace="<identifiant de l'espace>" -v facture="<uuid de la fiche>" -f 089-revenir-facture.sql
-- Ce que ça fait, SANS RIEN EFFACER (les scans sont en ajout seul) : remet PAR-DESSUS un scan « reprise:relecture-fond », copie du scan qui était affiché avant la relecture à fond
-- (donc le SIREN de la fiche est recalé par le déclencheur existant), puis les anciennes lignes (lues dans le journal « remplacement des lignes », champ « avant ») par
-- remplacer_lignes_facture (les lignes de la relecture sont ARCHIVÉES à leur tour). Refuse (erreur) si la fiche n'a pas de scan « relecture:fond », est décidée, archivée, corrigée à la main ou a des lignes affectées une par une (100).
-- Remet aussi les liens ligne -> article que portaient les anciennes lignes (retrouvés par la même clé que la relecture : référence, désignation, unité, quantité, montant). Refuse si la ligne de journal
-- « remplacement des lignes » est introuvable (jamais un tableau vide), ou si une ligne est contestée ou « à négocier ». Testé par outils/base/tests/89_relecture_fond.sql (R18).
select set_config('retour.facture', :'facture', true), set_config('app.espace_id', :'espace', true), set_config('app.utilisateur', 'migration', true), set_config('app.par_ou', 'migration', true);
create temp table retour_fond on commit drop as
select s.id as fond_id, (s.extraction #>> '{relecture_fond,scan_precedent}')::uuid as precedent_id, s.cree_le as quand,
       (select count(*) from public.factures_scans r where r.facture_id = s.facture_id and r.source_nom = 'reprise:relecture-fond') + 1 as n
  from public.factures_scans s
 where s.facture_id = :'facture'::uuid and s.source_nom = 'relecture:fond' order by s.rang desc limit 1;
do $$
begin
  if not exists (select 1 from retour_fond where precedent_id is not null) then raise exception 'Aucune relecture à fond à défaire sur cette fiche'; end if;
  if public.statut_de_facture((select facture_id from public.factures_scans where id = (select fond_id from retour_fond))) <> 'a_valider'
     or public.facture_a_corrections_en_vigueur((select facture_id from public.factures_scans where id = (select fond_id from retour_fond))) then
    raise exception 'La fiche est décidée ou corrigée à la main : rien n''est remis';
  end if;
  -- 100 (AF1) : des lignes affectées une par une (chantier, Stock, partage ou catégorie sur une ligne) ne se remplacent plus (remplacer_lignes_facture le refuserait aussi,
  -- lignes_affectees_a_la_main) : on le dit AVANT d'ajouter le scan. Base sans 100 (ou après 100-revenir.sql : repère affectation_achats() absent) : rien à vérifier.
  if to_regprocedure('public.affectation_achats()') is not null
     and public.facture_a_lignes_affectees((select facture_id from public.factures_scans where id = (select fond_id from retour_fond))) then
    raise exception 'Une ligne ou un bon de cette fiche a son propre chantier (ou sa propre catégorie) : remets-le sur « Comme au-dessus » d''abord ; rien n''est remis';
  end if;
end $$;
insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero, date_facture,
                                   montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur)
select 'reprise:relecture-fond', s.facture_id || '/retour-' || r.n, s.facture_id, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path, s.fournisseur, s.numero,
       s.date_facture, s.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction, s.extraction_erreur
  from retour_fond r join public.factures_scans s on s.id = r.precedent_id;
do $$
declare v_f uuid := current_setting('retour.facture')::uuid;
begin
  if exists (select 1 from public.contestations c where c.facture_id = v_f)
     or exists (select 1 from public.decisions_hausses d where d.facture_origine_id = v_f
                   or d.ligne_origine_id in (select l.id from public.lignes_facture_lues l where l.facture_id = v_f)) then
    raise exception 'Une ligne de cette facture est contestée ou à négocier : rien n''est remis';
  end if;
  if not exists (select 1 from public.journal_modifications j, retour_fond r
                  where j.table_nom = 'lignes_facture' and j.enregistrement_id = v_f and j.action = 'remplacement des lignes' and j.quand >= r.quand and jsonb_typeof(j.avant) = 'array' and jsonb_array_length(j.avant) > 0) then
    raise exception 'La ligne de journal du remplacement des lignes est introuvable : rien n''est remis (jamais un tableau vide)';
  end if;
end $$;
-- Les liens ligne -> article des lignes que la relecture a archivées, retrouvés par clé (avant le remplacement).
create temp table liens_retour on commit drop as
select distinct jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee, trim_scale(l.quantite), trim_scale(l.montant_ht))::text as cle,
       a.article_fournisseur_id as article
  from public.lignes_facture_lues l
  join public.lignes_facture_articles a on a.ligne_id = l.id
  join retour_fond r on true
 where l.facture_id = :'facture'::uuid and l.archive_le is not null and l.archive_le >= r.quand;
select public.remplacer_lignes_facture(:'facture'::uuid,
  (select j.avant from public.journal_modifications j, retour_fond r
             where j.table_nom = 'lignes_facture' and j.enregistrement_id = :'facture'::uuid and j.action = 'remplacement des lignes' and j.quand >= r.quand and jsonb_typeof(j.avant) = 'array' and jsonb_array_length(j.avant) > 0
             order by j.quand, j.id limit 1), 'migration', null) as lignes_remises;
insert into public.lignes_facture_articles (ligne_id, article_fournisseur_id)
select l.id, o.article
  from public.lignes_facture_lues l
  join liens_retour o on o.cle = jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee, trim_scale(l.quantite), trim_scale(l.montant_ht))::text
 where l.facture_id = :'facture'::uuid and l.archive_le is null
   and (select count(distinct x.article) from liens_retour x where x.cle = o.cle) = 1;
