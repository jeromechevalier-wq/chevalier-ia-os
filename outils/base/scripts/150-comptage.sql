-- 150 : COMPTAGE avant / après l'installation (pas une migration). LECTURE SEULE. Aucun nom, aucune référence, aucun montant : seulement des nombres.
-- Transaction en lecture seule, annulée à la fin (rien ne reste posé dans la séance). À jouer dans l'espace voulu (app.espace_id posé), par le compte propriétaire :
--   psql -X -v ON_ERROR_STOP=1 -f outils/base/scripts/150-comptage.sql
-- Avant et après l'installation : les MÊMES nombres (150 n'écrit aucune ligne ; seuls les appels du serveur, après une relecture, déplacent un regroupement).
-- La dernière requête dit combien de regroupements ont déjà suivi une référence corrigée (0 juste après l'installation).
begin transaction read only;
select (select count(*) from public.rapprochements_articles_tous r where r.archive_le is null) as regroupements_en_cours,
       (select count(*) from public.rapprochements_articles_tous r where r.archive_le is not null) as regroupements_archives,
       (select count(*) from public.articles_fournisseur) as articles_fournisseur,
       (select count(*) from public.articles_reference) as articles_internes,
       (select count(*) from public.lignes_facture_articles a where a.archive_le is null) as liens_en_cours;
select count(*) as regroupements_deja_suivis
  from public.journal_modifications j
 where j.table_nom = 'rapprochements_articles' and j.action = 'modification' and j.apres ->> 'quoi' = 'regroupement suit la reference corrigee';
rollback;
