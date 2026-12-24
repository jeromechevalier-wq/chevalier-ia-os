-- 185 : UNE TROISIÈME ÉTIQUETTE, « calcul », DANS LE REGISTRE DES TABLES (24/12/2026 ; décision du propriétaire du 24/12 ; suite de 001, règle 2).
-- PAS ENCORE INSTALLÉE. À installer APRÈS 050 (garde en tête), et après 108, 137 et 138 là où elles sont installées. Sauvegarde, répétition à blanc, UNE transaction
-- (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), comptage du registre par étiquette avant et après. Rejouable.
-- Modifie des données existantes : NON pour les données du métier (aucune ligne déplacée, aucun droit changé). Seules changent les lignes de STRUCTURE : quatre étiquettes du registre.
--
-- POURQUOI : le registre ne connaissait que « source » (la vérité vit ici) et « reflet » (copie d'une vérité d'ailleurs). Une table refaite à partir de nos sources n'est ni l'une ni
-- l'autre : elle ne se sauvegarde pas et ne se corrige pas comme une source (on corrige la source, puis on refait le calcul).
--
-- CE QUE FAIT CE FICHIER :
--   1. nature accepte « calcul » ; colonne neuve calcule_depuis : les tables d'où vient le résultat, OBLIGATOIRE pour un calcul ;
--   2. quatre tables passent de « source » à « calcul », chacune vérifiée dans le code (toute écriture directe y est refusée, même au propriétaire) :
--        affectations_reparties                    ranger_repartition_facture (108) recopie la vue v_affectation_lignes ;
--        carnets_hausses, carnets_hausses_lignes   la fonction de rangement des carnets (137, 161, 173) les refait à chaque changement d'une facture ;
--        factures_controles                        le serveur calcule la pastille, factures_controles_ecrire (138) la range.
--      Une table absente de cette base est simplement laissée de côté.
-- RESTENT « source », cas douteux laissés au propriétaire : lignes_facture_corrigees (garde la valeur tapée par une personne, aucune fonction ne la refait), factures_reperes et
-- previsionnel_reperes (des positions LUES sur un PDF, parfois par une IA : pas un calcul à partir de nos tables).
--
-- calcule_depuis N'EST PAS refusé pour une autre étiquette : un rejeu de 108, 137 ou 138 remet « source » sans vider cette colonne, et doit pouvoir passer. L'état final est contrôlé
-- par tests/01_structure.sql. APRÈS UN REJEU DE 108, 137 OU 138 : REJOUER 185. Retour arrière : scripts/185-revenir.sql.

do $$ begin
  if to_regprocedure('public.structure_debut()') is null or to_regprocedure('public.preparer_espaces()') is null then
    raise exception '185 demande la migration 050';
  end if;
end $$;
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

-- ------------------------------------------------------------------ 1. L'étiquette et sa preuve
alter table public.registre_tables add column if not exists calcule_depuis text[];
comment on column public.registre_tables.calcule_depuis is 'Pour un « calcul » : les tables (source ou reflet) à partir desquelles le résultat est refait. Vide pour une source ou un reflet.';
alter table public.registre_tables drop constraint if exists registre_tables_nature_check;
alter table public.registre_tables add constraint registre_tables_nature_check check (nature in ('source', 'reflet', 'calcul'));
alter table public.registre_tables drop constraint if exists registre_reflet_complet;
alter table public.registre_tables add constraint registre_reflet_complet check (
  (nature = 'source' and verite_ou is null and robot is null)
  or (nature = 'reflet' and char_length(btrim(coalesce(verite_ou, ''))) > 0 and char_length(btrim(coalesce(robot, ''))) > 0)
  or (nature = 'calcul' and verite_ou is null and robot is null and coalesce(cardinality(calcule_depuis), 0) > 0 and array_position(calcule_depuis, null) is null));

-- ------------------------------------------------------------------ 2. Les quatre tables calculées (les tables citées : celles dont un changement refait le calcul)
select public.structure_debut();
update public.registre_tables t set nature = 'calcul', calcule_depuis = x.depuis
  from (values
    ('affectations_reparties', array['affectations_achats', 'factures_identite', 'factures_scans', 'factures_corrections', 'factures_decisions', 'lignes_facture_lues', 'lignes_facture_corrigees']),
    ('carnets_hausses', array['factures_identite', 'factures_scans', 'factures_corrections', 'factures_decisions', 'lignes_facture_lues', 'lignes_facture_corrigees', 'lignes_facture_articles',
                              'fournisseurs', 'decisions_hausses', 'resultats_decisions', 'negociations_references']),
    ('carnets_hausses_lignes', array['factures_identite', 'factures_scans', 'factures_corrections', 'factures_decisions', 'lignes_facture_lues', 'lignes_facture_corrigees', 'lignes_facture_articles',
                                     'fournisseurs', 'decisions_hausses', 'resultats_decisions', 'negociations_references']),
    ('factures_controles', array['factures_identite', 'factures_scans', 'factures_decisions', 'factures_corrections', 'lignes_facture_lues', 'lignes_facture_corrigees', 'ibans_reconnus',
                                 'factures_a_la_main', 'factures_meme_confirmes', 'fournisseurs', 'etablissements_fournisseur',
                                 'factures_points_acquittes', 'achats_bl_liens'])) as x(nom_table, depuis)
 where t.espace_id = public.espace_modele() and t.nom_table = x.nom_table and (t.nature, t.calcule_depuis) is distinct from ('calcul'::text, x.depuis);
select public.remplir_mode_emploi();   -- la ligne de la colonne neuve
-- Après un retour arrière, la ligne existe déjà, archivée : on la remet en service.
update public.mode_emploi_champs set archive_le = null where objet = 'registre_tables' and champ = 'calcule_depuis' and archive_le is not null;
select public.structure_fin();
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
