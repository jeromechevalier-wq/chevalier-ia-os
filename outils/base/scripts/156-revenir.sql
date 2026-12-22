-- 156 : RETOUR ARRIÈRE (pas une migration ; joué par le test 156). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), avec l'accord du propriétaire. Rejouable, et sans effet si 156 n'est pas installée.
-- Il retire les deux fonctions de 156, RIEN D'AUTRE : aucune ligne écrite ni retirée. Les négociations ouvertes par elles, leurs réglages et leurs carnets restent justes
-- (ils sont ceux de 052, 060 et 137). La porte répond alors « pas encore installé » pour « proposer » et « ouvrir » ; les anciennes portes marchent comme avant.
-- À jouer AVANT 137-revenir.sql si on retire aussi 137. Pour tout remettre : migrations/156_negociation_porte.sql (rejouable).
drop function if exists public.ouvrir_negociation(uuid, date, numeric, uuid, numeric, uuid, date, numeric, text, text, uuid);
drop function if exists public.suggerer_negociation(uuid, uuid, date, numeric, text);
