-- Cultur'All — passa as interações simuladas da colega da tabela temporária para eventointeracao.
-- Pré-requisito: a tabela interacao_import já tem o CSV importado (Data > Import).
INSERT INTO culturall.eventointeracao
  (evitipo, eviidevento, eviidutilizador, evisessao, evidatahora, evidispositivo, eviorigem, eviidorganizador, evicategoria, evidistrito, evipreco, evisimulado)
SELECT s.evitipo, s.eviidevento, NULL, s.evisessao, s.evidatahora, s.evidispositivo, s.eviorigem,
       e.evidorganizador, c.catnome, l.locdistrito, COALESCE(e.evvalor, 0), 1
FROM culturall.interacao_import s
JOIN culturall.evento e ON e.idevento = s.eviidevento
JOIN culturall.categoria c ON c.idcategoria = e.evidcategoria
JOIN culturall.localizacao l ON l.idlocalizacao = e.evidlocalizacao;
-- Depois de verificar: DROP TABLE culturall.interacao_import;
-- Para desfazer: DELETE FROM culturall.eventointeracao WHERE evisimulado = 1;
