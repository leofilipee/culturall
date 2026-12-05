-- ============================================================
-- Cultur'All — Índices de desempenho para a lista de eventos
-- ============================================================
-- A lista pública calcula, para cada evento, a capa e o número de visualizações. Sem estes índices, a base de
-- dados tinha de ler as linhas inteiras da tabela imagem (cada uma com a fotografia em texto) e da tabela
-- eventointeracao. Com eles, as duas consultas ficam resolvidas só pelo índice.
-- Pode correr-se várias vezes (IF NOT EXISTS). Correr no TiDB depois do deploy.

CREATE INDEX IF NOT EXISTS idx_imagem_evento_tipo ON imagem (imgidevento, imgtipo);
CREATE INDEX IF NOT EXISTS idx_evi_views ON eventointeracao (evitipo, evisimulado, eviidevento);
