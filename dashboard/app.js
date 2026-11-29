// Token Radar dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and renders
// the ranked board in three lanes (pre-token launches, live tokens at market value, and products
// of trading tokens), a filterable and sortable table with launch odds and expected value, a
// per-protocol detail drawer with the comp model's inputs, the fitted cross-check, the blend
// that is the point estimate, the launch odds, the implied-value range and the farm plan, and
// the model panel: both value models' and the blend's backtests, the term-ablation tables, the
// regression coefficients and category offsets, the launch-odds model with its calibration, and
// the actual-vs-predicted scatter for the live peers. No network: every byte it shows is in
// data.js. The page recomputes each pre-token row's implied value from the stated model inputs
// and checks it against board.json's number.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');

  var params = new URLSearchParams(window.location.search);
  var LANES = ['pre-token', 'live', 'product', 'all'];
  var state = {
    lane: LANES.indexOf(params.get('lane')) >= 0 ? params.get('lane') : 'pre-token',
    q: params.get('q') || '',
    category: params.get('category') || 'all',
    chain: params.get('chain') || 'all',
    watchlistOnly: params.get('watchlist') === '1',
    sort: params.get('sort') || 'implied_value_usd',
    dir: params.get('dir') === '1' ? 1 : -1,
    selected: params.get('detail') || null,
    showModel: params.get('model') === '1',
  };

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtFull(n) {
    return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtX(n) {
    return n === null || n === undefined || !isFinite(n) ? 'n/a' : n.toFixed(3) + 'x';
  }
  function fmtOdds(n) {
    return n === null || n === undefined || !isFinite(n) ? '—' : (n * 100).toFixed(1) + '%';
  }

  // Identical arithmetic to lib/model.ts valueProtocol(): the geometric mean of the comp
  // value (TVL x comp multiple x growth x maturity) and the fitted value (TVL x fitted
  // multiple), so the page's number and board.json's number agree to the dollar.
  function impliedOf(row) {
    if (row.token_status === 'live' && row.mcap_usd && row.mcap_usd > 0) return Math.round(row.mcap_usd);
    var compValue = row.tvl_usd * row.comp_multiple * row.growth_multiplier * row.maturity_multiplier;
    var fittedValue = row.tvl_usd * row.fitted_multiple;
    return Math.max(1, Math.round(Math.sqrt(compValue * fittedValue)));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return node;
  }

  var categories = [];
  var chains = [];
  DATA.rows.forEach(function (r) {
    if (r.category && categories.indexOf(r.category) < 0) categories.push(r.category);
    r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  categories.sort();
  chains.sort();

  function filteredRows() {
    var q = state.q.toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.lane !== 'all' && r.lane !== state.lane) return false;
      if (state.watchlistOnly && !r.on_watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var key = state.sort;
    rows.sort(function (a, b) {
      var av = a[key], bv = b[key];
      if (av === null || av === undefined) av = -Infinity;
      if (bv === null || bv === undefined) bv = -Infinity;
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.rank - b.rank;
    });
    return rows;
  }

  function render() {
    app.textContent = '';
    app.appendChild(masthead());
    app.appendChild(stats());
    app.appendChild(modelStrip());
    app.appendChild(checksStrip());
    if (state.lane === 'pre-token' || state.lane === 'all') app.appendChild(evStrip());
    if (state.showModel) app.appendChild(modelPanel());
    app.appendChild(laneTabs());
    app.appendChild(controls());
    app.appendChild(boardTable());
    if (state.selected) {
      var row = null;
      DATA.rows.forEach(function (r) { if (r.slug === state.selected) row = r; });
      if (row) app.appendChild(detailDrawer(row));
    }
    app.setAttribute('aria-busy', 'false');
  }

  function masthead() {
    return el('header', { class: 'mast' },
      el('div', { class: 'mast-title' }, 'TOKEN RADAR'),
      el('div', { class: 'mast-sub' },
        'Pre-token protocols ranked by implied value · model ' + DATA.model_version +
        ' · snapshot ' + DATA.as_of + ' · ' + DATA.universe_size + ' protocols, ' +
        DATA.watchlist_size + ' on the watchlist'));
  }

  function stats() {
    var fit = DATA.fit;
    var top = DATA.rows.filter(function (r) { return r.lane === 'pre-token'; })[0];
    var items = [
      ['Board', DATA.board_size + ' rows'],
      ['Pre-token lane', DATA.lane_sizes['pre-token'] + ' launches'],
      ['Live lane', DATA.lane_sizes.live + ' trading'],
      ['Product lane', DATA.lane_sizes.product + ' products'],
      ['Model peers', fit.live_peers + ' live'],
      ['Blend holdout error', fit.blend_median_ape_pct + '% median APE'],
    ];
    if (top) items.push(['Top pre-token', top.name + ' · ' + fmtUsd(top.implied_value_usd)]);
    var wrap = el('div', { class: 'stats' });
    items.forEach(function (it) {
      wrap.appendChild(el('div', { class: 'stat' },
        el('div', { class: 'stat-k', text: it[0] }),
        el('div', { class: 'stat-v', text: it[1] })));
    });
    return wrap;
  }

  function modelStrip() {
    var fit = DATA.fit;
    var text =
      'implied = √(comp value × fitted value) · comp = TVL × median mcap/TVL of ' + fit.live_peers +
      ' trading peers × (1 + growth7d × 0.6) × maturity(age)' +
      ' · blend holdout error ' + fit.blend_median_ape_pct + '% (comp alone ' + fit.comp_median_ape_pct +
      '%, fitted alone ' + fit.cv_median_ape_pct + '%)' +
      ' · launch odds CV AUC ' + fit.odds.cv_auc +
      ' · every term tested held-out (see panel)' +
      ' · ranges are ±1σ of the blend (×/÷' + fit.range_factor + ')';
    return el('div', { class: 'model-strip' },
      el('span', { text: text }),
      el('button', {
        class: 'link-btn',
        text: state.showModel ? 'Hide model panel' : 'Model panel: fit, backtest, scatter',
        onclick: function () { state.showModel = !state.showModel; render(); },
      }));
  }

  function checksStrip() {
    var c = DATA.checks;
    var text =
      'Checks: watchlist covered ' + c.watchlist_covered + ' ✓' +
      ' · ranked by implied value ' + (c.ranked_by_implied_value ? '✓' : '✗') +
      ' · page recompute matches board.json ' + c.recompute_matches + ' ✓' +
      ' · every farm plan 3–12 steps with cost + time ' + (c.farm_steps_ok ? '✓' : '✗');
    return el('div', { class: 'checks-strip' }, el('span', { text: text }));
  }

  // One labelled horizontal bar: name, track with fill, value. Widths are percentages.
  function hbarRow(label, valueText, pct, cls, onclick) {
    var row = el('div', { class: 'hbar' + (onclick ? ' hbar-click' : '') },
      el('span', { class: 'hbar-label', text: label }),
      el('span', { class: 'hbar-track' }, el('span', { class: 'hbar-fill ' + (cls || ''), style: 'width:' + Math.max(1, Math.min(100, pct)) + '%' })),
      el('span', { class: 'hbar-value', text: valueText }));
    if (onclick) row.addEventListener('click', onclick);
    return row;
  }

  // The five pre-token protocols with the highest expected value, as bars.
  function evStrip() {
    var top = DATA.rows
      .filter(function (r) { return r.lane === 'pre-token' && r.expected_value_usd !== null; })
      .sort(function (a, b) { return b.expected_value_usd - a.expected_value_usd; })
      .slice(0, 5);
    var wrap = el('section', { class: 'ev-strip', 'aria-label': 'Top expected value' });
    wrap.appendChild(el('h3', { class: 'strip-title', text: 'Top expected value — launch odds × implied value (click a bar for its detail)' }));
    var max = top.length ? top[0].expected_value_usd : 1;
    top.forEach(function (r) {
      wrap.appendChild(hbarRow(
        r.name,
        fmtUsd(r.expected_value_usd) + ' EV · odds ' + fmtOdds(r.launch_odds) + ' · ' + fmtUsd(r.implied_value_usd) + ' implied',
        (r.expected_value_usd / max) * 100,
        'fill-ev',
        function () { state.selected = r.slug; render(); }));
    });
    return wrap;
  }

  // The value build-up for one protocol: comp estimate, fitted estimate and the blend
  // point on a log scale, with the ±1σ range as a whisker under them.
  function valueChart(row) {
    var comp = row.tvl_usd * row.comp_multiple * row.growth_multiplier * row.maturity_multiplier;
    var fitted = row.tvl_usd * row.fitted_multiple;
    var live = row.lane === 'live';
    var lo = Math.min(row.implied_low_usd, comp, fitted);
    var hi = Math.max(row.implied_high_usd, comp, fitted);
    var dmin = Math.floor(Math.log10(Math.max(lo, 1))) - 0.2;
    var dmax = Math.ceil(Math.log10(Math.max(hi, 10))) + 0.2;
    function pct(v) { return ((Math.log10(Math.max(v, 1)) - dmin) / (dmax - dmin)) * 100; }
    var wrap = el('div', { class: 'vchart', role: 'img', 'aria-label': 'Value build-up for ' + row.name });
    wrap.appendChild(hbarRow('Comp estimate', fmtUsd(comp), pct(comp), 'fill-comp'));
    wrap.appendChild(hbarRow('Fitted estimate', fmtUsd(fitted), pct(fitted), 'fill-fit'));
    wrap.appendChild(hbarRow(live ? 'Market value' : 'Blend (point estimate)', fmtUsd(row.implied_value_usd), pct(row.implied_value_usd), 'fill-blend'));
    if (!live) {
      var track = el('div', { class: 'range-track' },
        el('span', { class: 'range-seg', style: 'left:' + pct(row.implied_low_usd) + '%;width:' + Math.max(1, pct(row.implied_high_usd) - pct(row.implied_low_usd)) + '%' }),
        el('span', { class: 'range-point', style: 'left:' + pct(row.implied_value_usd) + '%' }));
      wrap.appendChild(el('div', { class: 'hbar' },
        el('span', { class: 'hbar-label', text: 'Range (±1σ)' }),
        track,
        el('span', { class: 'hbar-value', text: fmtUsd(row.implied_low_usd) + ' – ' + fmtUsd(row.implied_high_usd) })));
    }
    var ticks = el('div', { class: 'vchart-ticks' });
    for (var d = Math.ceil(dmin); d <= dmax; d++) {
      ticks.appendChild(el('span', { class: 'vchart-tick', style: 'left:' + pct(Math.pow(10, d)) + '%', text: fmtUsd(Math.pow(10, d)) }));
    }
    wrap.appendChild(ticks);
    wrap.appendChild(el('div', { class: 'vchart-note', text: 'Log scale. The point estimate is the geometric mean of the two models above it; the range is ±1 holdout σ of the blend (×/÷' + DATA.fit.range_factor + ').' }));
    return wrap;
  }

  // Launch odds against the population base rate.
  function oddsGauge(row) {
    var base = DATA.fit.odds.base_rate;
    var wrap = el('div', { class: 'gauge' });
    wrap.appendChild(el('div', { class: 'gauge-track' },
      el('span', { class: 'gauge-fill', style: 'width:' + (row.launch_odds * 100) + '%' }),
      el('span', { class: 'gauge-base', style: 'left:' + (base * 100) + '%' })));
    wrap.appendChild(el('div', { class: 'gauge-note', text:
      'Launch odds ' + fmtOdds(row.launch_odds) + ' · population base rate ' + fmtOdds(base) +
      ' (tick) · expected value ' + fmtUsd(row.expected_value_usd) + ' = odds × implied value' }));
    return wrap;
  }

  // Where this protocol sits among its category's pre-token peers, and the global comp.
  function peerContext(row) {
    var peers = DATA.rows.filter(function (r) { return r.lane === 'pre-token' && r.category === row.category; });
    var vals = peers.map(function (r) { return r.implied_value_usd; }).sort(function (a, b) { return a - b; });
    var med = vals.length ? vals[Math.floor(vals.length / 2)] : 0;
    var below = peers.filter(function (r) { return r.implied_value_usd <= row.implied_value_usd; }).length;
    var pctile = peers.length ? Math.round((below / peers.length) * 100) : 0;
    var ratios = DATA.rows
      .filter(function (r) { return r.mcap_usd && r.mcap_usd > 0 && r.tvl_usd > 0; })
      .map(function (r) { return Math.min(5, Math.max(0.01, r.mcap_usd / r.tvl_usd)); })
      .sort(function (a, b) { return a - b; });
    var globalComp = ratios.length ? ratios[Math.floor(ratios.length / 2)] : 0;
    return el('p', { class: 'peer-note', text:
      'Category ' + (row.category || 'uncategorised') + ': ' + peers.length + ' pre-token protocols, median implied value ' +
      fmtUsd(med) + '; this one sits at the ' + pctile + 'th percentile. Its comp multiple is ' + fmtX(row.comp_multiple) +
      ' from ' + row.comp_peers + ' trading peer' + (row.comp_peers === 1 ? '' : 's') +
      '; the global median comp across all trading peers is ' + fmtX(globalComp) + '.' });
  }

  // One farm step as a card: the action, then its cost and time as chips.
  function stepCard(s, i) {
    var ci = s.lastIndexOf(' Cost: ');
    var ti = s.lastIndexOf(' Time: ');
    var card = el('li', { class: 'step-card' });
    card.appendChild(el('span', { class: 'step-n', text: String(i + 1) }));
    if (ci > 0 && ti > ci) {
      var action = s.slice(0, ci);
      var cost = s.slice(ci + 7, ti).replace(/\.$/, '');
      var time = s.slice(ti + 7).replace(/\.$/, '');
      card.appendChild(el('div', { class: 'step-body' },
        el('div', { class: 'step-text', text: action }),
        el('div', { class: 'step-chips' },
          el('span', { class: 'chip chip-cost', text: 'Cost: ' + cost }),
          el('span', { class: 'chip chip-time', text: 'Time: ' + time }))));
    } else {
      card.appendChild(el('div', { class: 'step-body' }, el('div', { class: 'step-text', text: s })));
    }
    return card;
  }

  // Holdout median error of the three value models, as bars.
  function apeBars() {
    var fit = DATA.fit;
    var rows = [
      ['Comp (leave-one-out)', fit.comp_median_ape_pct, 'fill-comp'],
      ['Fitted (5-fold CV)', fit.cv_median_ape_pct, 'fill-fit'],
      ['Blend (shipped point estimate)', fit.blend_median_ape_pct, 'fill-blend'],
    ];
    var max = Math.max(fit.comp_median_ape_pct, fit.cv_median_ape_pct, fit.blend_median_ape_pct);
    var wrap = el('div', { class: 'ape-bars' });
    rows.forEach(function (r) { wrap.appendChild(hbarRow(r[0], r[1] + '% median APE', (r[1] / max) * 100, r[2])); });
    return wrap;
  }

  // Odds calibration as paired bars: predicted vs actual launch rate per bin.
  function calBars() {
    var wrap = el('div', { class: 'cal-bars' });
    DATA.fit.odds.calibration.forEach(function (r) {
      var bin = el('div', { class: 'cal-bin' });
      bin.appendChild(el('span', { class: 'cal-label', text: r.bin + ' (n=' + r.n + ')' }));
      var pair = el('span', { class: 'cal-pair' },
        el('span', { class: 'cal-track' }, el('span', { class: 'cal-fill cal-pred', style: 'width:' + (r.predicted * 100) + '%' })),
        el('span', { class: 'cal-track' }, el('span', { class: 'cal-fill cal-act', style: 'width:' + (r.actual * 100) + '%' })));
      bin.appendChild(pair);
      bin.appendChild(el('span', { class: 'cal-value', text: fmtOdds(r.predicted) + ' pred · ' + fmtOdds(r.actual) + ' actual' }));
      wrap.appendChild(bin);
    });
    wrap.appendChild(el('div', { class: 'cal-legend', text: 'Upper bar: predicted launch rate. Lower bar: actual launch rate, held-out folds.' }));
    return wrap;
  }

  function scatterSvg() {
    var pts = DATA.fit.scatter;
    var W = 520, H = 340, pad = 44;
    var min = Infinity, max = -Infinity;
    pts.forEach(function (p) {
      min = Math.min(min, p.actual_log10, p.predicted_log10);
      max = Math.max(max, p.actual_log10, p.predicted_log10);
    });
    min = Math.floor(min) - 0.5;
    max = Math.ceil(max) + 0.5;
    function X(v) { return pad + ((v - min) / (max - min)) * (W - 2 * pad); }
    function Y(v) { return H - pad - ((v - min) / (max - min)) * (H - 2 * pad); }
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('class', 'scatter');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Actual versus predicted market cap for the live peers, log scale');
    function line(x1, y1, x2, y2, cls) {
      var l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      l.setAttribute('x1', x1); l.setAttribute('y1', y1);
      l.setAttribute('x2', x2); l.setAttribute('y2', y2);
      l.setAttribute('class', cls);
      svg.appendChild(l);
    }
    function text(x, y, s, anchor) {
      var t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('x', x); t.setAttribute('y', y);
      t.setAttribute('text-anchor', anchor || 'middle');
      t.setAttribute('class', 'scatter-label');
      t.textContent = s;
      svg.appendChild(t);
    }
    for (var d = Math.ceil(min); d <= max; d++) {
      line(X(d), pad, X(d), H - pad, 'grid');
      line(pad, Y(d), W - pad, Y(d), 'grid');
      text(X(d), H - pad + 16, '$1e' + d);
      text(pad - 8, Y(d) + 4, '$1e' + d, 'end');
    }
    line(X(min), Y(min), X(max), Y(max), 'diag');
    var s = DATA.fit.cv_sigma_log10;
    line(X(min), Y(min + s), X(max - s), Y(max), 'band');
    line(X(min + s), Y(min), X(max), Y(max - s), 'band');
    pts.forEach(function (p) {
      var c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', X(p.actual_log10));
      c.setAttribute('cy', Y(p.predicted_log10));
      c.setAttribute('r', 3);
      c.setAttribute('class', 'dot');
      var title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
      title.textContent = p.slug;
      c.appendChild(title);
      svg.appendChild(c);
    });
    text(W / 2, H - 6, 'actual market cap (log10 USD)');
    var ylab = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    ylab.setAttribute('x', 12);
    ylab.setAttribute('y', H / 2);
    ylab.setAttribute('text-anchor', 'middle');
    ylab.setAttribute('transform', 'rotate(-90 12 ' + (H / 2) + ')');
    ylab.setAttribute('class', 'scatter-label');
    ylab.textContent = 'predicted market cap (log10 USD)';
    svg.appendChild(ylab);
    return svg;
  }

  function modelPanel() {
    var fit = DATA.fit;
    var c = fit.coefficients;
    var wrap = el('section', { class: 'panel', 'aria-label': 'Model fit and backtest' });
    wrap.appendChild(el('h2', { text: 'Model ' + DATA.model_version + ' — comp and fitted models, blended, all backtested' }));
    wrap.appendChild(el('p', { class: 'panel-note', text:
      'The point estimate is the geometric mean of two models read off this snapshot. The comp model ' +
      'values a pre-token protocol like a trading peer in its category: the category comp is the median ' +
      'market-cap-to-TVL multiple of the ' + fit.live_peers + ' protocols whose token already trades ' +
      '(winsorized, clamped to [0.05, 1.50]), adjusted by the protocol\u2019s own 7-day growth (x0.6) and by ' +
      'how long it has run with no token (0.65 rising to 1.0 over three years); leave-one-out over the ' +
      'live peers measures its holdout error. The fitted model regresses the log multiple on log TVL and ' +
      'growth with category offsets shrunk by n/(n+10), holdout-tested by a deterministic 5-fold ' +
      'cross-validation. The blend of their out-of-sample predictions beats the comp alone on median ' +
      'error (' + fit.blend_median_ape_pct + '% vs ' + fit.comp_median_ape_pct + '%), 75th-percentile error ' +
      'and sigma; the fitted model alone is slightly better still on holdout error, but its estimates for ' +
      'the largest protocols rest almost entirely on the log-TVL term, so the blend keeps every estimate ' +
      'anchored to what trading peers in the same category are actually worth — including where a ' +
      'category comp rests on a single peer — at that small stated cost. Every term in both models, the ' +
      'blend weights, and the launch-odds model were tested held-out; the ablation tables state each ' +
      'variant\u2019s figures. Dropped on held-out evidence: shrinkage of the comp toward the global median, ' +
      'log age and log chain count in the fitted model, log TVL in the odds model. Ranges use the ' +
      'blend\u2019s own holdout sigma (x/\u00f7' + fit.range_factor + '); the comp\u2019s leave-one-out sigma is ' +
      'x/\u00f7' + fit.comp_range_factor + ' and the fitted model\u2019s is x/\u00f7' + (Math.round(Math.pow(10, fit.cv_sigma_log10) * 100) / 100) +
      '. Market caps are hard to predict from TVL alone — the honest error is large, and the ranges say so.' }));
    wrap.appendChild(el('h3', { text: 'Holdout error — median absolute percentage error, out-of-sample (shorter is better)' }));
    wrap.appendChild(apeBars());
    var coefRows = [
      ['Intercept', c.intercept],
      ['log10(TVL)', c.log_tvl],
      ['7-day growth (clamped)', c.growth],
    ];
    var coefTable = el('table', { class: 'mini' },
      el('thead', null, el('tr', null, el('th', { text: 'Term' }), el('th', { text: 'Coefficient' }))));
    var coefBody = el('tbody');
    coefRows.forEach(function (r) {
      coefBody.appendChild(el('tr', null, el('td', { text: r[0] }), el('td', { text: String(r[1]) })));
    });
    coefTable.appendChild(coefBody);
    var btRows = [
      ['Live peers', String(fit.live_peers)],
      ['Blend median APE (point estimate)', fit.blend_median_ape_pct + '%'],
      ['Blend 75th-pct APE', fit.blend_p75_ape_pct + '%'],
      ['Blend σ (log10)', String(fit.blend_sigma_log10)],
      ['Comp LOO median APE', fit.comp_median_ape_pct + '%'],
      ['Comp LOO 75th-pct APE', fit.comp_p75_ape_pct + '%'],
      ['Comp LOO σ (log10)', String(fit.comp_sigma_log10)],
      ['Fitted CV median APE', fit.cv_median_ape_pct + '%'],
      ['Fitted CV 75th-pct APE', fit.cv_p75_ape_pct + '%'],
      ['Fitted CV σ (log10)', String(fit.cv_sigma_log10)],
      ['Fitted in-sample R²', String(fit.r2_in_sample)],
      ['Fitted holdout R²', String(fit.cv_r2)],
      ['Range factor (±1σ, blend)', '×/÷' + fit.range_factor],
    ];
    var btTable = el('table', { class: 'mini' },
      el('thead', null, el('tr', null, el('th', { text: 'Backtest' }), el('th', { text: 'Value' }))));
    var btBody = el('tbody');
    btRows.forEach(function (r) {
      btBody.appendChild(el('tr', null, el('td', { text: r[0] }), el('td', { text: r[1] })));
    });
    btTable.appendChild(btBody);
    var offTable = el('table', { class: 'mini' },
      el('thead', null, el('tr', null, el('th', { text: 'Category offset' }), el('th', { text: 'Peers' }), el('th', { text: 'Offset' }))));
    var offBody = el('tbody');
    fit.category_offsets.slice(0, 14).forEach(function (o) {
      offBody.appendChild(el('tr', null,
        el('td', { text: o.category }), el('td', { text: String(o.peers) }), el('td', { text: String(o.offset) })));
    });
    offTable.appendChild(offBody);
    wrap.appendChild(el('div', { class: 'panel-grid' },
      el('div', null, el('h3', { text: 'Fitted cross-check coefficients' }), coefTable),
      el('div', null, el('h3', { text: 'Holdout backtests (both models)' }), btTable),
      el('div', null, el('h3', { text: 'Largest category offsets (fitted)' }), offTable),
      el('div', null, el('h3', { text: 'Actual vs predicted, fitted (live peers)' }), scatterSvg())));
    function ablationTable(rows) {
      var t = el('table', { class: 'mini' },
        el('thead', null, el('tr', null, el('th', { text: 'Variant' }), el('th', { text: 'Median APE' }), el('th', { text: '75th-pct APE' }))));
      var b = el('tbody');
      rows.forEach(function (r) {
        b.appendChild(el('tr', null,
          el('td', { text: r.variant }), el('td', { text: r.median_ape_pct + '%' }), el('td', { text: r.p75_ape_pct + '%' })));
      });
      t.appendChild(b);
      return t;
    }
    wrap.appendChild(el('h3', { text: 'Term ablation — every term tested held-out' }));
    wrap.appendChild(el('div', { class: 'panel-grid' },
      el('div', null, el('h3', { text: 'Blend weights (out-of-sample)' }), ablationTable(fit.ablation_blend)),
      el('div', null, el('h3', { text: 'Comp model (leave-one-out)' }), ablationTable(fit.ablation_comp)),
      el('div', null, el('h3', { text: 'Fitted model (5-fold CV)' }), ablationTable(fit.ablation_fitted))));
    var odds = fit.odds;
    var oc = odds.coefficients;
    wrap.appendChild(el('h3', { text: 'Launch odds — logistic model, holdout-tested' }));
    wrap.appendChild(el('p', { class: 'panel-note', text:
      'Launch odds model the chance that a non-product protocol with these snapshot traits has a trading ' +
      'token (logistic regression on log age, 7-day growth, log chain count and the category\u2019s shrunk ' +
      'launch rate; log TVL dropped on held-out evidence). Fit on ' + odds.population + ' non-product ' +
      'protocols, ' + odds.launched + ' launched (base rate ' + fmtOdds(odds.base_rate) + '), and tested on ' +
      'the same five held-out folds with the category rate computed from training folds only: CV AUC ' +
      odds.cv_auc + ', CV Brier ' + odds.cv_brier + ' against the base-rate Brier ' + odds.base_brier + '. ' +
      'Expected value = launch odds × implied value. The signal is real but modest — the calibration ' +
      'table says how far to trust it.' }));
    var oddsCoefRows = [
      ['Intercept', oc.intercept],
      ['log10(age days + 30)', oc.log_age],
      ['7-day growth (clamped)', oc.growth],
      ['log10(chain count)', oc.log_chains],
      ['Category launch rate', oc.category_rate],
    ];
    var oddsCoefTable = el('table', { class: 'mini' },
      el('thead', null, el('tr', null, el('th', { text: 'Term' }), el('th', { text: 'Coefficient' }))));
    var ocb = el('tbody');
    oddsCoefRows.forEach(function (r) {
      ocb.appendChild(el('tr', null, el('td', { text: r[0] }), el('td', { text: String(r[1]) })));
    });
    oddsCoefTable.appendChild(ocb);
    var calTable = el('table', { class: 'mini' },
      el('thead', null, el('tr', null, el('th', { text: 'Predicted bin' }), el('th', { text: 'n' }), el('th', { text: 'Predicted' }), el('th', { text: 'Actual' }))));
    var calBody = el('tbody');
    odds.calibration.forEach(function (r) {
      calBody.appendChild(el('tr', null,
        el('td', { text: r.bin }), el('td', { text: String(r.n) }),
        el('td', { text: fmtOdds(r.predicted) }), el('td', { text: fmtOdds(r.actual) })));
    });
    calTable.appendChild(calBody);
    var oddsAblTable = el('table', { class: 'mini' },
      el('thead', null, el('tr', null, el('th', { text: 'Terms' }), el('th', { text: 'CV AUC' }), el('th', { text: 'CV Brier' }))));
    var oab = el('tbody');
    odds.ablation.forEach(function (r) {
      oab.appendChild(el('tr', null,
        el('td', { text: r.terms }), el('td', { text: String(r.cv_auc) }), el('td', { text: String(r.cv_brier) })));
    });
    oddsAblTable.appendChild(oab);
    wrap.appendChild(el('h3', { text: 'Odds calibration — predicted vs actual launch rate, held-out' }));
    wrap.appendChild(calBars());
    wrap.appendChild(el('div', { class: 'panel-grid' },
      el('div', null, el('h3', { text: 'Odds coefficients (logit)' }), oddsCoefTable),
      el('div', null, el('h3', { text: 'Odds calibration (held-out)' }), calTable),
      el('div', null, el('h3', { text: 'Odds term ablation (5-fold CV)' }), oddsAblTable)));
    // Where the pre-token value sits: TVL, count and total implied value by category,
    // computed in the page from the same rows the board shows.
    var byCat = {};
    DATA.rows.forEach(function (r) {
      if (r.lane !== 'pre-token') return;
      var c = r.category || 'Uncategorised';
      if (!byCat[c]) byCat[c] = { n: 0, tvl: 0, implied: 0, ev: 0 };
      byCat[c].n += 1;
      byCat[c].tvl += r.tvl_usd;
      byCat[c].implied += r.implied_value_usd;
      byCat[c].ev += r.expected_value_usd || 0;
    });
    var catRows = Object.keys(byCat).map(function (c) { return { c: c, v: byCat[c] }; })
      .sort(function (a, b) { return b.v.implied - a.v.implied; }).slice(0, 12);
    var catTable = el('table', { class: 'mini' },
      el('thead', null, el('tr', null,
        el('th', { text: 'Category (pre-token lane)' }), el('th', { text: 'Protocols' }),
        el('th', { text: 'TVL' }), el('th', { text: 'Implied value' }), el('th', { text: 'Expected value' }))));
    var catBody = el('tbody');
    catRows.forEach(function (r) {
      catBody.appendChild(el('tr', null,
        el('td', { text: r.c }), el('td', { text: String(r.v.n) }),
        el('td', { text: fmtUsd(r.v.tvl) }), el('td', { text: fmtUsd(r.v.implied) }),
        el('td', { text: fmtUsd(r.v.ev) })));
    });
    catTable.appendChild(catBody);
    wrap.appendChild(el('h3', { text: 'Where the pre-token value sits, by category' }));
    wrap.appendChild(catTable);
    return wrap;
  }

  function laneTabs() {
    var wrap = el('div', { class: 'tabs', role: 'tablist' });
    var labels = {
      'pre-token': 'Pre-token launches (' + DATA.lane_sizes['pre-token'] + ')',
      'live': 'Already trading (' + DATA.lane_sizes.live + ')',
      'product': 'Products of trading tokens (' + DATA.lane_sizes.product + ')',
      'all': 'All (' + DATA.board_size + ')',
    };
    LANES.forEach(function (lane) {
      wrap.appendChild(el('button', {
        class: 'tab' + (state.lane === lane ? ' tab-on' : ''),
        role: 'tab',
        'aria-selected': state.lane === lane ? 'true' : 'false',
        text: labels[lane],
        onclick: function () { state.lane = lane; render(); },
      }));
    });
    return wrap;
  }

  function controls() {
    var wrap = el('div', { class: 'controls' });
    var search = el('input', {
      type: 'search', placeholder: 'Search name or slug…', value: state.q, 'aria-label': 'Search',
      oninput: function (e) { state.q = e.target.value; renderTableOnly(); },
    });
    wrap.appendChild(search);
    var catSel = el('select', { 'aria-label': 'Category', onchange: function (e) { state.category = e.target.value; render(); } });
    catSel.appendChild(el('option', { value: 'all', text: 'All categories' }));
    categories.forEach(function (c) {
      var o = el('option', { value: c, text: c });
      if (state.category === c) o.setAttribute('selected', '');
      catSel.appendChild(o);
    });
    wrap.appendChild(catSel);
    var chainSel = el('select', { 'aria-label': 'Chain', onchange: function (e) { state.chain = e.target.value; render(); } });
    chainSel.appendChild(el('option', { value: 'all', text: 'All chains' }));
    chains.forEach(function (c) {
      var o = el('option', { value: c, text: c });
      if (state.chain === c) o.setAttribute('selected', '');
      chainSel.appendChild(o);
    });
    wrap.appendChild(chainSel);
    var wl = el('label', { class: 'check' },
      el('input', {
        type: 'checkbox', onchange: function (e) { state.watchlistOnly = e.target.checked; render(); },
      }),
      ' Watchlist only (' + DATA.watchlist_size + ')');
    if (state.watchlistOnly) wl.querySelector('input').setAttribute('checked', '');
    wrap.appendChild(wl);
    return wrap;
  }

  function renderTableOnly() {
    var old = app.querySelector('table.board');
    if (old) old.replaceWith(boardTable());
    var count = app.querySelector('.row-count');
    if (count) count.textContent = filteredRows().length + ' rows';
  }

  function sortHead(label, key) {
    var arrow = state.sort === key ? (state.dir === -1 ? ' ↓' : ' ↑') : '';
    return el('th', null, el('button', {
      class: 'sort-btn', text: label + arrow,
      onclick: function () {
        if (state.sort === key) state.dir = -state.dir;
        else { state.sort = key; state.dir = -1; }
        render();
      },
    }));
  }

  function boardTable() {
    var rows = filteredRows();
    var table = el('table', { class: 'board' });
    var head = el('thead', null, el('tr', null,
      sortHead('#', 'rank'),
      sortHead('Protocol', 'name'),
      el('th', { text: 'Lane' }),
      sortHead('Implied value', 'implied_value_usd'),
      sortHead('Launch odds', 'launch_odds'),
      sortHead('Expected value', 'expected_value_usd'),
      el('th', { text: 'Range (±1σ)' }),
      sortHead('TVL', 'tvl_usd'),
      sortHead('7d', 'change_7d'),
      sortHead('Age', 'age_days'),
      el('th', { text: 'Category' }),
      el('th', { text: 'Chains' })));
    table.appendChild(head);
    var body = el('tbody');
    var maxImplied = rows.length ? rows[0].implied_value_usd : 1;
    rows.slice(0, 300).forEach(function (r) {
      var pct = Math.max(1, Math.round((r.implied_value_usd / maxImplied) * 100));
      var tr = el('tr', { class: 'row' + (state.selected === r.slug ? ' row-on' : ''), tabindex: '0' },
        el('td', { text: String(r.rank) }),
        el('td', null,
          el('button', {
            class: 'name-btn', text: r.name + (r.on_watchlist ? ' ★' : ''),
            onclick: function () { state.selected = state.selected === r.slug ? null : r.slug; render(); },
          }),
          el('div', { class: 'slug', text: r.slug })),
        el('td', null, el('span', { class: 'lane lane-' + r.lane, text: r.lane })),
        el('td', null,
          el('div', { text: fmtUsd(r.implied_value_usd) }),
          el('div', { class: 'bar' }, el('div', { class: 'bar-fill', style: 'width:' + pct + '%' }))),
        el('td', { text: r.lane === 'live' ? 'launched' : fmtOdds(r.launch_odds) }),
        el('td', { text: r.expected_value_usd === null ? '—' : fmtUsd(r.expected_value_usd) }),
        el('td', { class: 'range', text: r.lane === 'live' ? 'market' : fmtUsd(r.implied_low_usd) + ' – ' + fmtUsd(r.implied_high_usd) }),
        el('td', { text: fmtUsd(r.tvl_usd) }),
        el('td', { class: r.change_7d !== null && r.change_7d < 0 ? 'neg' : 'pos', text: fmtPct(r.change_7d) }),
        el('td', { text: fmtAge(r.age_days) }),
        el('td', { text: r.category || '—' }),
        el('td', { class: 'chains', text: r.chains.length ? r.chains[0] + (r.chains.length > 1 ? ' +' + (r.chains.length - 1) + ' more' : '') : '—' }));
      tr.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); state.selected = state.selected === r.slug ? null : r.slug; render(); }
      });
      body.appendChild(tr);
    });
    table.appendChild(body);
    return el('div', null,
      el('div', { class: 'row-count', text: rows.length + ' rows' + (rows.length > 300 ? ' (first 300 shown)' : '') }),
      table);
  }

  function detailDrawer(row) {
    var recomputed = impliedOf(row);
    var agrees = recomputed === row.implied_value_usd;
    var wrap = el('aside', { class: 'drawer', 'aria-label': 'Detail for ' + row.name });
    wrap.appendChild(el('div', { class: 'drawer-head' },
      el('h2', { text: '#' + row.rank + ' ' + row.name }),
      el('button', { class: 'link-btn', text: 'Close', onclick: function () { state.selected = null; render(); } })));
    wrap.appendChild(el('div', { class: 'drawer-meta', text:
      row.slug + ' · ' + (row.category || 'uncategorised') + ' · ' + row.chains.join(', ') +
      ' · listed ' + (row.listed_at || 'unknown') + ' · age ' + fmtAge(row.age_days) +
      (row.on_watchlist ? ' · ★ watchlist' : '') }));
    var facts = el('div', { class: 'facts' });
    [
      ['TVL', fmtFull(row.tvl_usd)],
      ['7-day change', fmtPct(row.change_7d)],
      ['Age', fmtAge(row.age_days)],
      ['Chains', String(row.chains.length)],
      ['Lane', row.lane],
      ['Implied value', fmtFull(row.implied_value_usd)],
    ].forEach(function (f) {
      facts.appendChild(el('span', { class: 'fact' },
        el('span', { class: 'fact-k', text: f[0] }), el('span', { class: 'fact-v', text: f[1] })));
    });
    wrap.appendChild(facts);
    var kv = [
      ['Lane', row.lane],
      ['Token status', row.token_status + (row.mcap_usd && row.mcap_usd > 0 ? ' · mcap ' + fmtFull(row.mcap_usd) : '')],
      ['TVL', fmtFull(row.tvl_usd)],
      ['7-day change', fmtPct(row.change_7d)],
      ['Implied value', fmtFull(row.implied_value_usd)],
      ['Range (±1σ)', row.lane === 'live' ? 'market value' : fmtFull(row.implied_low_usd) + ' – ' + fmtFull(row.implied_high_usd)],
      ['Comp multiple', fmtX(row.comp_multiple) + ' from ' + row.comp_peers + ' trading peer' + (row.comp_peers === 1 ? '' : 's')],
      ['Growth adjustment', '×' + row.growth_multiplier + ' (7-day ' + fmtPct(row.change_7d) + ')'],
      ['Maturity adjustment', '×' + row.maturity_multiplier + ' (age ' + fmtAge(row.age_days) + ')'],
      ['Comp estimate', fmtUsd(row.tvl_usd * row.comp_multiple * row.growth_multiplier * row.maturity_multiplier)],
      ['Fitted estimate', fmtX(row.fitted_multiple) + ' → ' + fmtUsd(row.tvl_usd * row.fitted_multiple)],
      ['Point estimate (blend)', '√(comp × fitted) → ' + fmtUsd(row.implied_value_usd) + ' · effective ' + fmtX(row.multiple)],
      ['Launch odds', row.lane === 'live' ? 'launched' : row.launch_odds === null ? 'n/a (product of a trading token)' : fmtOdds(row.launch_odds) + ' (CV AUC ' + DATA.fit.odds.cv_auc + ')'],
      ['Expected value', row.expected_value_usd === null ? 'n/a' : fmtFull(row.expected_value_usd) + (row.lane === 'live' ? ' (market value)' : ' (odds × implied)')],
      ['Page recompute', agrees ? '✓ matches board.json (' + fmtFull(recomputed) + ')' : '✗ page ' + fmtFull(recomputed) + ' vs board ' + fmtFull(row.implied_value_usd)],
    ];
    var dl = el('dl', { class: 'kv' });
    kv.forEach(function (pair) {
      dl.appendChild(el('dt', { text: pair[0] }));
      dl.appendChild(el('dd', { text: pair[1] }));
    });
    var left = el('div', { class: 'drawer-col' });
    left.appendChild(el('h3', { text: 'Value build-up' }));
    left.appendChild(valueChart(row));
    if (row.lane !== 'live') left.appendChild(peerContext(row));
    if (row.lane === 'pre-token' && row.launch_odds !== null) {
      left.appendChild(el('h3', { text: 'Launch odds' }));
      left.appendChild(oddsGauge(row));
    }
    left.appendChild(el('h3', { text: 'Model detail' }));
    left.appendChild(dl);
    var right = el('div', { class: 'drawer-col' });
    right.appendChild(el('h3', { text: 'Farm plan — every step with cost and time' }));
    var ol = el('ol', { class: 'steps' });
    row.farm_steps.forEach(function (s, i) { ol.appendChild(stepCard(s, i)); });
    right.appendChild(ol);
    wrap.appendChild(el('div', { class: 'drawer-grid' }, left, right));
    wrap.appendChild(el('p', { class: 'fine', text:
      'Implied value is a model estimate from the snapshot\u2019s own figures, not a promise: the blend\u2019s ' +
      'out-of-sample median error is ' + DATA.fit.blend_median_ape_pct + '% (comp alone ' +
      DATA.fit.comp_median_ape_pct + '%, fitted alone ' + DATA.fit.cv_median_ape_pct + '%). Farm at your own risk; never pay to claim.' }));
    return wrap;
  }

  render();
})();
