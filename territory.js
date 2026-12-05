/*
 * Cultur'All — Território (componente SIG do Painel de Administração).
 * Cartografia temática por distrito, I de Moran global e mapa de decisão.
 * Lê /api/analytics (campo "territory"); limites e população em distritos.js.
 */
(() => {
  const METRICS = {
    clicksPop: { label: 'Cliques em bilhetes por 10 mil hab.', digits: 1, moran: true },
    viewsPop: { label: 'Visualizações por 10 mil hab.', digits: 1, moran: true },
    eventsPop: { label: 'Eventos por 10 mil hab.', digits: 2, moran: true },
    ctr: { label: 'Taxa de clique (%)', digits: 1 },
    paidShare: { label: 'Eventos pagos (%)', digits: 0 },
    decision: { label: 'Mapa de decisão' }
  };
  // Regras do mapa de decisão (a validar pelo grupo).
  const MIN_PAID_VIEWS = 30;
  const PILOT_SHARE = 0.2;
  const WATCH_SHARE = 0.02;
  const COLORS = ['#f2d0bb', '#e2a283', '#c4603e', '#8f3320'];
  const ZERO = '#f8f0ea';
  const NO_DATA = '#d9d4d0';
  const DECISIONS = { Piloto: '#8f3320', Observar: '#e3a02f', 'Dados insuficientes': NO_DATA };
  const CATEGORIES = ['Arte e Exposições', 'Bem Estar', 'Cinema', 'Comédia', 'Concertos', 'Dança', 'Festivais', 'Gastronomia', 'Literatura', 'Mercados e Feiras', 'Moda', 'Outros', 'Família', 'Teatro'];
  const DATA_MODES = { todos: 'Reais + simulados', real: 'Dados reais', simulado: 'Só simulados' };

  const fmt = (value, digits = 0) => (value === null || value === undefined ? '—' : value.toLocaleString('pt-PT', { minimumFractionDigits: digits, maximumFractionDigits: digits }));
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date());

  const buildRows = (geo, territory) => {
    const byName = new Map(territory.map((item) => [item.district, item]));
    const totalClicks = Object.keys(geo).reduce((sum, name) => sum + (byName.get(name)?.clicks ?? 0), 0);
    return Object.entries(geo).map(([name, shape]) => {
      const item = byName.get(name) ?? {};
      const row = {
        name, pop: shape.pop, neighbours: shape.viz,
        events: item.events ?? 0, paid: item.paid ?? 0, medianPrice: item.medianPrice ?? null,
        views: item.views ?? 0, paidViews: item.paidViews ?? 0, clicks: item.clicks ?? 0
      };
      const per10k = (value) => (value / shape.pop) * 10000;
      row.clicksPop = per10k(row.clicks);
      row.viewsPop = per10k(row.views);
      row.eventsPop = per10k(row.events);
      row.ctr = row.paidViews >= MIN_PAID_VIEWS ? (row.clicks / row.paidViews) * 100 : null;
      row.paidShare = row.events ? (row.paid / row.events) * 100 : null;
      row.share = totalClicks ? row.clicks / totalClicks : 0;
      const enough = row.paidViews >= MIN_PAID_VIEWS;
      row.decision = enough && row.share >= PILOT_SHARE ? 'Piloto' : enough && row.share >= WATCH_SHARE ? 'Observar' : 'Dados insuficientes';
      return row;
    });
  };

  // I de Moran global, vizinhança por contiguidade, pesos normalizados por linha, 999 permutações.
  const moran = (rows, key) => {
    const names = rows.map((row) => row.name);
    const values = rows.map((row) => row[key]);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const z = values.map((value) => value - mean);
    const denominator = z.reduce((a, b) => a + b * b, 0);
    if (!denominator) return null;
    const links = rows.map((row) => row.neighbours.map((name) => names.indexOf(name)).filter((i) => i >= 0));
    const statistic = (v) => v.reduce((sum, value, i) => sum + (links[i].length ? value * (links[i].reduce((a, j) => a + v[j], 0) / links[i].length) : 0), 0) / denominator;
    const observed = statistic(z);
    let seed = 12345;
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    let atLeast = 0;
    const shuffled = z.slice();
    for (let run = 0; run < 999; run += 1) {
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      if (statistic(shuffled) >= observed) atLeast += 1;
    }
    return { i: observed, p: (atLeast + 1) / 1000 };
  };

  // Quatro classes por quantis sobre os valores positivos; o zero tem classe própria.
  const breaksFor = (rows, key) => {
    const sorted = rows.map((row) => row[key]).filter((value) => value > 0).sort((a, b) => a - b);
    if (!sorted.length) return [];
    const cuts = [0.25, 0.5, 0.75].map((q) => sorted[Math.floor(q * sorted.length)]);
    return [...new Set(cuts)].filter((cut) => cut > sorted[0]);
  };

  const mount = (root) => {
    const source = window.CULTURALL_DISTRITOS;
    if (!root || root.dataset.territoryMounted === 'true') return;
    if (!source) {
      root.textContent = 'Não foi possível carregar os limites dos distritos (distritos.js).';
      return;
    }
    root.dataset.territoryMounted = 'true';
    const state = { metric: 'clicksPop', from: `${today().slice(0, 4)}-01-01`, to: today(), category: '', data: 'todos', selected: 'Lisboa' };
    let rows = [];
    let payload = null;
    let ticket = 0;
    const options = (map, selected) => Object.entries(map).map(([value, label]) => `<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`).join('');

    root.innerHTML = `
      <section class="analytics territory" aria-label="Análise territorial">
        <header class="analytics-head">
          <div><h2>Território</h2><p>Onde faz sentido testar a bilheteira integrada? Análise por distrito, Portugal continental.</p></div>
          <button class="table-toggle" type="button" data-geo-export disabled>Exportar CSV</button>
        </header>
        <form class="analytics-controls">
          <label>Indicador <select data-geo="metric">${options(Object.fromEntries(Object.entries(METRICS).map(([k, m]) => [k, m.label])), state.metric)}</select></label>
          <label>De <input type="date" data-geo="from" value="${state.from}" /></label>
          <label>Até <input type="date" data-geo="to" value="${state.to}" /></label>
          <label>Categoria <select data-geo="category"><option value="">Todas</option>${CATEGORIES.map((c) => `<option>${c}</option>`).join('')}</select></label>
          <label>Dados <select data-geo="data">${options(DATA_MODES, state.data)}</select></label>
        </form>
        <p class="analytics-note" data-geo-note role="status" aria-live="polite"></p>
        <div class="kpi-grid analytics-kpis" data-geo-kpis></div>
        <div class="territory-grid">
          <article class="stats-card">
            <header><div><h2 data-geo-title></h2><p>Escolhe um distrito para ver o detalhe.</p></div></header>
            <div class="territory-map">
              <svg viewBox="${source.viewBox}" role="group" aria-label="Mapa dos distritos"></svg>
              <ul class="territory-legend" data-geo-legend></ul>
            </div>
          </article>
          <article class="stats-card"><header><div><h2 data-geo-name></h2><p data-geo-decision></p></div></header><dl class="territory-detail" data-geo-detail></dl></article>
        </div>
        <article class="stats-card"><header><div><h2>Todos os distritos</h2><p>Ordenados pelo indicador escolhido.</p></div></header><div class="admin-table-wrap" data-geo-table></div></article>
        <p class="territory-source">Limites: CAOP (DGT), simplificados. População: Censos 2021 (INE). Eventos: publicados com início no período. Taxa de clique: cliques ÷ visualizações de eventos pagos (mínimo ${MIN_PAID_VIEWS}).
        Decisão: <strong>Piloto</strong> com pelo menos ${PILOT_SHARE * 100}% dos cliques; <strong>Observar</strong> com pelo menos ${WATCH_SHARE * 100}%; ambos exigem ${MIN_PAID_VIEWS} visualizações de pagos.</p>
      </section>`;

    const $ = (selector) => root.querySelector(selector);
    const svg = $('svg');
    const paths = new Map();
    Object.entries(source.distritos).forEach(([name, shape]) => {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', shape.d);
      path.setAttribute('tabindex', '0');
      path.setAttribute('role', 'button');
      path.setAttribute('aria-label', name);
      path.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'title'));
      const pick = () => { state.selected = name; draw(); };
      path.addEventListener('click', pick);
      path.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(); } });
      svg.appendChild(path);
      paths.set(name, path);
    });

    const draw = () => {
      if (!payload) return;
      const metric = METRICS[state.metric];
      const isDecision = state.metric === 'decision';
      const breaks = isDecision ? [] : breaksFor(rows, state.metric);
      const colourFor = (row) => {
        if (isDecision) return DECISIONS[row.decision];
        const value = row[state.metric];
        if (value === null) return NO_DATA;
        if (value === 0) return ZERO;
        return COLORS[breaks.filter((cut) => value >= cut).length];
      };
      const shown = (row) => (isDecision ? row.decision : fmt(row[state.metric], metric.digits));
      rows.forEach((row) => {
        const path = paths.get(row.name);
        path.setAttribute('fill', colourFor(row));
        path.classList.toggle('selected', row.name === state.selected);
        path.querySelector('title').textContent = `${row.name}: ${shown(row)}`;
      });
      svg.appendChild(paths.get(state.selected));

      $('[data-geo-title]').textContent = metric.label;
      let legend;
      if (isDecision) {
        legend = Object.entries(DECISIONS).map(([label, colour]) => [colour, label]);
      } else {
        const d = metric.digits;
        legend = breaks.length
          ? [...breaks, null].map((cut, i) => [COLORS[i], i === 0 ? `abaixo de ${fmt(breaks[0], d)}` : cut === null ? `${fmt(breaks[i - 1], d)} ou mais` : `${fmt(breaks[i - 1], d)} a ${fmt(cut, d)}`])
          : rows.some((row) => row[state.metric] > 0) ? [[COLORS[0], 'Sem variação']] : [];
        if (rows.some((row) => row[state.metric] === 0)) legend.unshift([ZERO, 'zero']);
        if (rows.some((row) => row[state.metric] === null)) legend.push([NO_DATA, 'Dados insuficientes']);
      }
      $('[data-geo-legend]').innerHTML = legend.map(([colour, label]) => `<li><i style="background:${colour}"></i>${label}</li>`).join('');

      const row = rows.find((item) => item.name === state.selected);
      $('[data-geo-name]').textContent = row.name;
      $('[data-geo-decision]').textContent = `Decisão: ${row.decision}`;
      $('[data-geo-detail]').innerHTML = [
        ['População', fmt(row.pop)], ['Eventos', fmt(row.events)], ['Eventos pagos', row.paidShare === null ? '—' : `${fmt(row.paidShare)}%`],
        ['Preço mediano', row.medianPrice === null ? '—' : `${fmt(row.medianPrice, 2)} €`], ['Visualizações', fmt(row.views)],
        ['Cliques em bilhetes', fmt(row.clicks)], ['Peso nos cliques', `${fmt(row.share * 100, 1)}%`],
        ['Taxa de clique', row.ctr === null ? '—' : `${fmt(row.ctr, 1)}%`], ['Cliques por 10 mil hab.', fmt(row.clicksPop, 1)]
      ].map(([term, value]) => `<div><dt>${term}</dt><dd>${value}</dd></div>`).join('');

      const key = isDecision ? 'clicks' : state.metric;
      const ordered = rows.slice().sort((a, b) => (b[key] ?? -1) - (a[key] ?? -1));
      $('[data-geo-table]').innerHTML = `<table class="admin-table"><thead><tr><th>Distrito</th><th>Eventos</th><th>Cliques</th><th>Taxa</th><th>Cliques/10 mil</th><th>Decisão</th></tr></thead><tbody>${ordered.map((item) => `<tr><td>${item.name}</td><td>${fmt(item.events)}</td><td>${fmt(item.clicks)}</td><td>${item.ctr === null ? '—' : `${fmt(item.ctr, 1)}%`}</td><td>${fmt(item.clicksPop, 1)}</td><td>${item.decision}</td></tr>`).join('')}</tbody></table>`;

      const totalClicks = rows.reduce((sum, item) => sum + item.clicks, 0);
      const top = rows.filter((item) => item.name === 'Lisboa' || item.name === 'Porto').reduce((sum, item) => sum + item.clicks, 0);
      const spatial = metric.moran ? moran(rows, state.metric) : null;
      const kpi = (label, value, hint) => `<article class="kpi"><span>${label}</span><strong>${value}</strong><small>${hint}</small></article>`;
      $('[data-geo-kpis]').innerHTML = [
        kpi('Cliques em bilhetes', fmt(totalClicks), 'no continente'),
        kpi('Lisboa + Porto', totalClicks ? `${fmt((top / totalClicks) * 100)}%` : '—', 'dos cliques'),
        kpi('Distritos com eventos', `${rows.filter((item) => item.events).length}/18`, 'no período'),
        kpi('I de Moran', spatial ? fmt(spatial.i, 2) : '—', spatial ? `p = ${fmt(spatial.p, 3)} (unilateral) · exploratório, n = 18` : 'só para indicadores por habitante')
      ].join('');
    };

    const exportCsv = () => {
      const header = ['distrito', 'populacao', 'eventos', 'eventos_pagos', 'preco_mediano', 'visualizacoes', 'visualizacoes_pagos', 'cliques', 'cliques_10mil', 'visualizacoes_10mil', 'eventos_10mil', 'taxa_clique_pct', 'decisao'];
      const number = (value, digits = 4) => (value === null ? '' : String(Number(value.toFixed(digits))).replace('.', ','));
      const lines = rows.map((r) => [r.name, r.pop, r.events, r.paid, number(r.medianPrice, 2), r.views, r.paidViews, r.clicks, number(r.clicksPop), number(r.viewsPop), number(r.eventsPop), number(r.ctr), r.decision]);
      const csv = `﻿${[header, ...lines].map((line) => line.join(';')).join('\r\n')}`;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      link.download = `culturall-territorio-${payload.range.from}-${payload.range.to}-${state.data}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
    };

    const load = async () => {
      const current = ++ticket;
      const note = $('[data-geo-note]');
      const exportButton = $('[data-geo-export]');
      note.hidden = false;
      note.textContent = 'A carregar o território…';
      exportButton.disabled = true;
      try {
        const params = new URLSearchParams({ granularity: 'month', from: state.from, to: state.to, data: state.data });
        if (state.category) params.set('category', state.category);
        const response = await fetch(`/api/analytics?${params}`, { credentials: 'same-origin' });
        const body = await response.json().catch(() => null);
        if (current !== ticket) return;
        if (!response.ok || !body?.ok) throw new Error(body?.message || `Erro HTTP ${response.status}.`);
        if (!Array.isArray(body.territory)) throw new Error('A API ainda não devolve dados territoriais. Publica também o ficheiro da pasta api.');
        payload = body;
        rows = buildRows(source.distritos, body.territory);
        const notes = [`Período aplicado: ${body.range.from} a ${body.range.to}.`];
        if (state.data !== 'real') notes.push('Inclui dados simulados.');
        if (!rows.some((row) => row.views || row.clicks)) notes.push('Sem interações neste período.');
        const outside = body.territory.filter((item) => !source.distritos[item.district]);
        const outsideEvents = outside.reduce((sum, item) => sum + item.events, 0);
        const outsideClicks = outside.reduce((sum, item) => sum + item.clicks, 0);
        if (outsideEvents || outsideClicks) notes.push(`Fora do mapa (outros locais): eventos ${fmt(outsideEvents)}, cliques ${fmt(outsideClicks)}.`);
        note.textContent = notes.join(' ');
        exportButton.disabled = false;
        draw();
      } catch (error) {
        if (current !== ticket) return;
        payload = null;
        note.textContent = `Não foi possível carregar: ${error.message}`;
        $('[data-geo-kpis]').innerHTML = '';
        $('[data-geo-table]').innerHTML = '';
        $('[data-geo-detail]').innerHTML = '';
        paths.forEach((path) => path.setAttribute('fill', NO_DATA));
      }
    };

    $('form').addEventListener('submit', (event) => event.preventDefault());
    $('form').addEventListener('change', (event) => {
      const key = event.target.dataset.geo;
      if (!key) return;
      state[key] = event.target.value;
      if (key === 'metric') draw(); else load();
    });
    $('[data-geo-export]').addEventListener('click', exportCsv);
    load();
  };

  window.CulturAllTerritory = { mount };
})();
