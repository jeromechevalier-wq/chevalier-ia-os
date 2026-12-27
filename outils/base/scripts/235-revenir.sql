-- 235 : RETOUR ARRIÈRE (pas une migration ; joué par le test 235). Compte propriétaire des tables. Retire la fonction bl_liste() puis la vue v_bl_liste : aucune table, aucune ligne touchée ; rejouable.
-- À jouer AVANT 157-revenir.sql (la vue lit v_bl_rapprochement). L'écran « Bons de livraison » dit alors « pas encore installé ». Pour tout remettre : migrations/235_bl_liste.sql.
drop function if exists public.bl_liste();
drop view if exists public.v_bl_liste;
