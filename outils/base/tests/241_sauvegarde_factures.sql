-- 241 : la sauvegarde lit la vue des factures (PR C1). Données INVENTÉES seulement.
\ir aides.inc
reset role;

grant robot_sauvegarde to current_user with set true, inherit false;

-- C1-9 : les deux fonctions gardent les droits de l'appelant (la sécurité par ligne s'applique).
do $$ begin
  perform pg_temp.egal((select bool_or(prosecdef) from pg_proc where oid in ('public.corrections_entete_dernieres(uuid)'::regprocedure, 'public.rentabilite_mode_au(date)'::regprocedure)), false, 'C1-9 : pas de security definer');
end $$;

-- C1-10 : TOUT ce que la sauvegarde lit par une vue s'ouvre avec ce rôle. Ses deux requêtes sont jouées TELLES QUELLES (recopiées de base.js, le test
-- C1-10 de tests/sauvegarde-client.fonctions.test.js le vérifie) : un « count(*) » n'évalue pas les colonnes, et ne voit pas qu'une fonction est interdite.
-- Chaque vue sur laquelle elles s'appuient, à toute profondeur, est lisible et applique les droits de l'appelant. Les colonnes que la sauvegarde ne lit
-- pas ne sont pas ouvertes pour autant (ex. une fonction de v_chantiers_en_vigueur reste interdite au rôle).
create temp view vues_lues as
  with recursive lues(oid) as (
    select 'public.v_factures_detail'::regclass::oid
    union
    select d.refobjid from lues l join pg_rewrite w on w.ev_class = l.oid
      join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = w.oid and d.refclassid = 'pg_class'::regclass and d.refobjid <> l.oid
      join pg_class c on c.oid = d.refobjid and c.relkind in ('v', 'm')
  )
  select oid::regclass as v from lues;
grant select on vues_lues to robot_sauvegarde;

set role robot_sauvegarde;
select pg_temp.entrer('espace-241', '');
-- base.js, SQL_FACTURES
  select id::text, fournisseur, numero, date_facture::text as date_facture, type_document, montant_ht::text as montant_ht,
         montant_tva::text as montant_tva, montant_ttc::text as montant_ttc, chantier, statut
    from public.v_factures_detail order by date_facture nulls last, fournisseur, numero;
-- base.js, SQL_PDF_DES_FACTURES
prepare pdf_des_factures(text) as
  select facture_id::text as facture_id, fichier_path from (
    select facture_id, fichier_path, rang from public.factures_scans where espace_id = $1
    union all
    select j.facture_id, s.fichier_path, s.rang from public.factures_pdf_joints j
      join public.factures_scans s on s.espace_id = j.espace_id and s.id = j.scan_id where j.espace_id = $1
  ) x where facture_id is not null and fichier_path is not null order by rang;
execute pdf_des_factures('espace-241');
deallocate pdf_des_factures;
do $$
declare v text;
begin
  perform pg_temp.egal((select count(*) > 1 from vues_lues), true, 'C1-10 : les vues sous la vue des factures sont bien trouvées');
  select string_agg(l.v::text, ', ') into v from vues_lues l join pg_class c on c.oid = l.v
   where not has_table_privilege(l.v, 'select') or not coalesce(c.reloptions::text ~ 'security_invoker=(true|on)', false);
  if v is not null then raise exception 'C1-10 : vue fermée au rôle, ou qui lit avec les droits de son auteur : %', v; end if;
  perform pg_temp.doit_echouer('delete from public.factures_identite', 'MESSAGE:permission denied');
end $$;
reset role;

-- C1-10 : sans les droits de 241, la vraie requête des factures est refusée (l'essai ci-dessus voit donc bien un droit qui manque).
begin;
revoke execute on function public.corrections_entete_dernieres(uuid), public.rentabilite_mode_au(date) from robot_sauvegarde;
set local role robot_sauvegarde;
select pg_temp.entrer('espace-241', '');
do $$ begin
  perform pg_temp.doit_echouer('select id, fournisseur, numero, date_facture, type_document, montant_ht, montant_tva, montant_ttc, chantier, statut from public.v_factures_detail', 'MESSAGE:permission denied');
end $$;
rollback;
