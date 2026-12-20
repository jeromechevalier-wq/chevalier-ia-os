-- 134 : un repère de facture s'archive par l'AUTRE voie aussi (20/12/2026, relecture de la PR du cadre du numéro de la facture).
-- PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, avec l'accord du propriétaire : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après identiques,
-- dans chaque espace qui a le module Achats. Prérequis : 127 (la table `factures_reperes` et son déclencheur de garde). Indépendante de 133, installée avec elle.
-- ORDRE : 133 et 134 AVANT la mise en ligne des fonctions.
--
-- LE DÉFAUT CORRIGÉ : deux voies écrivent les repères, la lecture des factures (`robot_lecture`, voie « robot:lecture ») et l'écran (`porte`, voie « ecran » : le rattrapage). Remplacer un cadre,
-- c'est ARCHIVER l'ancien puis ranger le nouveau. Or le déclencheur du socle écrit la voie courante dans `par_ou` à chaque modification, AVANT le déclencheur de garde de 127, qui comparait
-- toutes les colonnes sauf quatre : `par_ou` changeait, et l'archivage d'un cadre rangé par l'AUTRE voie était refusé (« Un repère ne se modifie pas : il s'archive »). Un cadre rangé par le
-- rattrapage ne pouvait donc pas être remplacé par la lecture, et l'inverse.
-- CE QUE FAIT CE FICHIER, ET RIEN D'AUTRE : `factures_reperes_garde()` est refaite par « create or replace », IDENTIQUE à celle de 127, avec `par_ou` ajouté aux DEUX listes de colonnes
-- ignorées de la comparaison d'archivage. Les voies autorisées ne changent pas (n8n, les assistants et toute autre voie restent refusés) ; toute autre colonne modifiée reste refusée ; un
-- repère archivé ne se désarchive toujours pas. Aucune table, colonne, contrainte, donnée, droit, ligne de registre ni de mode d'emploi. Le déclencheur posé par 127 appelle la fonction par
-- son nom : il n'est pas refait.
-- PIÈGE DU REJEU : 127 rejouée SEULE remet la garde d'avant (et la liste à trois natures). ORDRE DE REJEU : 127, puis 133 ET 134 (règle générale : tout rejeu va jusqu'à la dernière migration).
-- REJEU : rejouable autant de fois qu'on veut (create or replace ; la fonction ne reçoit aucun droit d'exécution, comme en 127 : un déclencheur n'en a pas besoin).
-- Retour arrière : rejouer 127 puis 133 (la garde d'avant revient).
-- Prouvée par le test 134_reperes_archivage_autre_voie.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.factures_reperes') is null or to_regprocedure('public.factures_reperes_garde()') is null then
    raise exception '134 demande la migration 127 (table factures_reperes et son déclencheur de garde)';
  end if;
end $$;

-- ------------------------------------------------------------------ La garde : celle de 127, `par_ou` hors de la comparaison d'archivage
create or replace function public.factures_reperes_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if not ((current_user = 'robot_lecture' and coalesce(current_setting('app.par_ou', true), '') = 'robot:lecture')
       or (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'ecran')) then
    raise exception 'Repères de factures : écriture réservée à la lecture des factures et à l''écran' using errcode = 'P0001', detail = 'reperes_voie_refusee';
  end if;
  if tg_op = 'INSERT' then
    -- Le repère entoure une ligne de CETTE facture, et le scan est celui de la ligne (jamais un autre).
    if not exists (select 1 from public.lignes_facture_lues l where l.id = new.ligne_id and l.facture_id = new.facture_id and l.scan_id is not distinct from new.scan_id) then
      raise exception 'Ce repère n''entoure pas une ligne de cette facture' using errcode = 'P0001', detail = 'reperes_ligne_incoherente';
    end if;
    return new;
  end if;
  -- Seul l'archivage se modifie : toute autre colonne est refusée, et un repère archivé ne se désarchive pas. `par_ou` est mis de côté (134) : le socle y écrit la voie de celui qui archive.
  if (to_jsonb(new) - array['archive_le', 'archive_par', 'modifie_le', 'modifie_par', 'par_ou']) is distinct from (to_jsonb(old) - array['archive_le', 'archive_par', 'modifie_le', 'modifie_par', 'par_ou']) then
    raise exception 'Un repère ne se modifie pas : il s''archive' using errcode = 'P0001', detail = 'reperes_archivage_seul';
  end if;
  if old.archive_le is not null and new.archive_le is distinct from old.archive_le then
    raise exception 'Un repère archivé ne se désarchive pas et ne se réarchive pas' using errcode = 'P0001', detail = 'reperes_archivage_seul';
  end if;
  return new;
end $$;
revoke all on function public.factures_reperes_garde() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;   -- comme 127 : aucun droit d'exécution

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
