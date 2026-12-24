-- 202-revenir : retire les deux déclencheurs de 202 (les agences ne redemandent plus de contrôle, comme avant). Aucune ligne supprimée ; rejouer 202 les remet.
drop trigger if exists zy_controles_agence_ajout on public.etablissements_fournisseur;
drop trigger if exists zy_controles_agence on public.etablissements_fournisseur;
