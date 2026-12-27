-- 230 et 227 réécrivent toutes deux v_bl_facture. Données INVENTÉES (aides des bons de livraison). Dans les DEUX ordres : 230 reste la version rapide et garde
-- la phrase en vigueur (« Aucun BL » avec 227, « Pas de BL » sans), et son retour arrière aussi ; un rejeu ou un retour de 227 demande de rejouer 230.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
\ir aides_bl.inc
select public.preparer_espace('espace-a');
select pg_temp.devant('espace-a');
set role porte;
select count(*) from public.creer_fournisseur(pg_temp.siren('7100001'), 'Fournisseur 1', null, null, null, null, 'alice@exemple.test');
do $$ begin
  perform pg_temp.fa('A', pg_temp.bons('101', '102'));
  perform pg_temp.fa('B', pg_temp.bons('201'));
  perform public.choisir_bl(pg_temp.id('A'), 'ligne', l.id, 'pas_de_bl', null, null) from public.lignes_facture_detail l where l.facture_id = pg_temp.id('A');
end $$;
reset role;
-- etat(mot, rapide) : la phrase de la facture dont tous les bons sont sans BL, et la forme de la vue (rapide : regroupement « bool_or »).
create function pg_temp.etat(p_mot text, p_rapide boolean, p_quoi text) returns void language plpgsql as $$
begin
  perform pg_temp.devant('espace-a');
  set role porte;
  perform pg_temp.egal((select raison_texte from public.v_bl_facture where facture_id = pg_temp.id('A')), 'Tous les bons de cette facture sont « ' || p_mot || ' ».', p_quoi || ' : la phrase');
  reset role;
  perform pg_temp.egal(pg_get_viewdef('public.v_bl_facture'::regclass) ~ 'bool_or', p_rapide, p_quoi || ' : version rapide');
end $$;
select pg_temp.etat('Aucun BL', true, 'base à jour');
\ir ../migrations/227_pas_de_bl_automatique.sql
select pg_temp.etat('Aucun BL', false, '227 rejouée seule : phrase gardée, mais version lente');
\ir ../migrations/230_vues_plus_rapides.sql
select pg_temp.etat('Aucun BL', true, '227 puis 230');
\ir ../scripts/230-revenir.sql
select pg_temp.etat('Aucun BL', false, '230 revenue, 227 installée');
\ir ../scripts/227-revenir.sql
\ir ../migrations/230_vues_plus_rapides.sql
select pg_temp.etat('Pas de BL', true, '227 revenue puis 230');
\ir ../scripts/230-revenir.sql
select pg_temp.etat('Pas de BL', false, '230 revenue, sans 227');
\ir ../migrations/230_vues_plus_rapides.sql
\ir ../migrations/227_pas_de_bl_automatique.sql
\ir ../migrations/230_vues_plus_rapides.sql
select pg_temp.etat('Aucun BL', true, '230, puis 227, puis 230');
-- Et les mêmes lignes avant / après, 227 installée.
\ir 230_comparer.inc
