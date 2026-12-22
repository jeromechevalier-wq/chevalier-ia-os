-- 139 : REPRISE des BL reçus AVANT l'installation de 139 (pas une migration). Rien ne se lit d'office à l'installation : c'est ce geste, explicite, par lots, qui le demande.
-- Compte propriétaire, sur la base de l'espace, EN UNE TRANSACTION, avec l'accord du propriétaire. Deux temps :
--   1. ESSAI À BLANC (rien n'est écrit) : combien de BL restent à lire, combien ce lot en prend, et le coût estimé en euros (moyenne des lectures déjà payées dans cette base ;
--      « inconnu » s'il n'y en a aucune) :
--        psql -X -1 -v ON_ERROR_STOP=1 -v espace=<espace> -v lot=50 -v ecrire=false -f outils/base/scripts/139-reprise-bl.sql
--   2. LE LOT, après l'accord : la même commande avec -v ecrire=true. La routine planifiée lit ensuite ces BL (au plus 200 par jour, avec ceux du jour), le coût est dit après coup.
--      Recommencer lot par lot (le suivant prend les BL suivants, du plus ancien au plus récent).
-- Lot : 1 à 500 BL. Un BL déjà demandé ou déjà lu n'est jamais repris deux fois.
\if :{?espace}
\else
  \echo 'Donne l''espace : -v espace=<identifiant de l''espace>'
  \quit
\endif
select set_config('app.espace_id', :'espace', false);
select set_config('app.utilisateur', 'migration', false);
select jsonb_pretty(public.bl_reprise_preparer(:'lot'::integer, :'ecrire'::boolean)) as reprise_bl;
select set_config('app.utilisateur', '', false);
