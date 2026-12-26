/* ==========================================================================
   What's My Tax Rate — application logic
   Vanilla JS, no dependencies, no build step.
   ========================================================================== */
(function () {
  'use strict';

  var F = window.TAX_FEDERAL;
  var S = window.TAX_STATES;
  var H = window.TAX_HISTORY;

  /* ---------------------------------------------------------------- utils */

  var $ = function (id) { return document.getElementById(id); };

  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

  function money(n) {
    return '$' + Math.round(n).toLocaleString('en-US');
  }
  function moneyPrecise(n) {
    return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  }
  /* FIX #2 — every rate on the page goes through here. Nothing renders a raw
     float ever again. */
  function pct(n, dp) {
    if (!isFinite(n)) n = 0;
    return n.toFixed(dp === undefined ? 1 : dp) + '%';
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ------------------------------------------------------------ tax engine */

  // Walk a bracket array, returning total tax, the marginal rate reached, and
  // a per-bracket ledger. Shared by federal and graduated-state calculations.
  function applyBrackets(taxable, brackets) {
    var tax = 0, marginal = 0, rows = [];
    for (var i = 0; i < brackets.length; i++) {
      var b = brackets[i];
      var top = (b.max === null || b.max === undefined) ? Infinity : b.max;
      var amt = clamp(taxable - b.min, 0, top - b.min);
      var owed = amt * b.rate;
      if (amt > 0) { tax += owed; marginal = b.rate; }
      rows.push({ rate: b.rate, min: b.min, max: top, amount: amt, tax: owed });
    }
    return { tax: tax, marginal: marginal, rows: rows };
  }

  function federal(gross, status) {
    var std = F.standardDeduction[status];
    var taxable = Math.max(0, gross - std);
    var r = applyBrackets(taxable, F.brackets[status]);
    return {
      standardDeduction: std,
      taxable: taxable,
      tax: r.tax,
      marginal: r.marginal,
      rows: r.rows
    };
  }

  /* Split contributions into the two buckets that behave differently:
     everything reduces income-taxable wages, but only cafeteria-plan money
     also reduces the wage base FICA is charged on. */
  function shelterTotals(contrib, code) {
    var st = S[code] || {};
    var conf = st.pretaxConformity || {};
    var incomeFed = 0, incomeState = 0, ficaExempt = 0;
    F.shelters.forEach(function (s) {
      var amt = Math.max(0, contrib[s.key] || 0);
      if (!amt) return;
      incomeFed += amt;
      // A handful of states tax contributions the federal system exempts.
      if (conf[s.key] === false) { /* no state benefit */ } else { incomeState += amt; }
      if (s.savesFica) ficaExempt += amt;
    });
    return { incomeFed: incomeFed, incomeState: incomeState, ficaExempt: ficaExempt,
             total: incomeFed };
  }

  // FIX #17 — wage-base cap, and the Additional Medicare Tax above the
  // filing-status threshold, are both modelled explicitly.
  function fica(gross, status) {
    var ss = Math.min(gross, F.fica.ssWageBase) * F.fica.ssRate;
    var medicare = gross * F.fica.medicareRate;
    var addlThreshold = F.fica.addlMedicareThreshold[status];
    var addl = Math.max(0, gross - addlThreshold) * F.fica.addlMedicareRate;
    return {
      ss: ss,
      medicare: medicare,
      addl: addl,
      tax: ss + medicare + addl,
      // Marginal FICA on the next dollar — drops to 1.45% above the wage base.
      marginal: (gross < F.fica.ssWageBase ? F.fica.ssRate : 0)
              + F.fica.medicareRate
              + (gross >= addlThreshold ? F.fica.addlMedicareRate : 0)
    };
  }

  /* FIX (P0 from the audit) — state tax is computed on STATE taxable income:
     gross minus that state's own standard deduction, then its own brackets,
     then any personal-exemption credit. It is never a flat rate on gross. */
  function state(gross, status, code) {
    var st = S[code];
    if (!st || st.type === 'none') {
      return { tax: 0, marginal: 0, taxable: 0, standardDeduction: 0, name: st ? st.name : '', none: true };
    }
    var std = (st.standardDeduction && st.standardDeduction[status]) || 0;
    var taxable = Math.max(0, gross - std);
    var brackets = st.brackets[status] || st.brackets.single;
    var r = applyBrackets(taxable, brackets);
    var credit = (st.personalExemptionCredit && st.personalExemptionCredit[status]) || 0;
    var tax = Math.max(0, r.tax - credit);
    return {
      tax: tax,
      marginal: r.marginal,
      taxable: taxable,
      standardDeduction: std,
      credit: credit,
      name: st.name,
      none: false
    };
  }

  function compute(gross, status, code, contrib) {
    var sh = shelterTotals(contrib || {}, code);

    var f = federal(Math.max(0, gross - sh.incomeFed), status);
    var c = fica(Math.max(0, gross - sh.ficaExempt), status);
    var s = state(Math.max(0, gross - sh.incomeState), status, code);

    // Puerto Rico: a bona fide resident's PR-source wages are excluded from US
    // federal income tax under IRC §933, so federal income tax is zero. FICA
    // still applies; PR taxes the wages through the "state" slot.
    if ((S[code] || {}).federalExcluded) {
      f = { standardDeduction: 0, taxable: 0, tax: 0, marginal: 0, rows: [], excluded: true };
    }

    var total = f.tax + c.tax + s.tax;
    return {
      gross: gross,
      contributed: sh.total,
      shelter: sh,
      federal: f,
      fica: c,
      state: s,
      totalTax: total,
      // Cash that reaches your bank account — contributions have left it, but
      // they are still your money, sitting in your own accounts.
      takeHome: gross - total - sh.total,
      // Effective rates are always quoted against GROSS, so sheltering income
      // visibly moves them. That is the whole point of the panel.
      fedEffective: gross > 0 ? (f.tax / gross) * 100 : 0,
      fedMarginal: f.marginal * 100,
      allInEffective: gross > 0 ? (total / gross) * 100 : 0,
      allInMarginal: (f.marginal + c.marginal + s.marginal) * 100
    };
  }

  /* -------------------------------------------------------------- state UI */

  var STATUSES = [
    { key: 'single', label: 'Single' },
    { key: 'mfj',    label: 'Married, joint' },
    { key: 'hoh',    label: 'Head of household' },
    { key: 'mfs',    label: 'Married, separate' }
  ];
  var QUICKPICKS = [50000, 75000, 100000, 150000, 250000];
  var RAISE_AMOUNTS = [1000, 5000, 10000];

  var ui = { gross: 75000, status: 'single', state: 'NC', raise: 1000, bonus: 10000,
             ageBand: 'u50', variant: {}, contrib: {},
             itm: { prop: 0, mortgage: 0, charity: 0, medical: 0 },
             ret: { ss: 30000, other: 40000 } };

  /* FIX #9 — the whole state of the page lives in the URL, so any result is
     a shareable link. */
  function readURL() {
    var p = new URLSearchParams(location.search);
    var inc = parseInt(p.get('income'), 10);
    if (isFinite(inc) && inc >= 0) ui.gross = clamp(inc, 0, F.maxIncome);
    var st = p.get('status');
    if (st && F.standardDeduction[st] !== undefined) ui.status = st;
    var stt = (p.get('state') || '').toUpperCase();
    if (stt && S[stt]) ui.state = stt;
    var age = p.get('age');
    for (var a = 0; a < F.ageBands.length; a++) if (F.ageBands[a].key === age) ui.ageBand = age;
    Object.keys(ITM_KEYS).forEach(function (k) {
      var v = parseInt(p.get(ITM_KEYS[k]), 10);
      if (isFinite(v) && v > 0) ui.itm[k] = clamp(v, 0, F.maxIncome);
    });
    var ssv = parseInt(p.get('ss'), 10); if (isFinite(ssv) && ssv >= 0) ui.ret.ss = clamp(ssv, 0, F.maxIncome);
    var oiv = parseInt(p.get('oi'), 10); if (isFinite(oiv) && oiv >= 0) ui.ret.other = clamp(oiv, 0, F.maxIncome);
    // Read variant toggles BEFORE contributions — the clamp below depends on
    // them (family HSA / both-spouse 401(k) raise the ceiling). Status is
    // already read above, which mfjOnly variants gate on.
    F.shelters.forEach(function (s) {
      if (!s.variants) return;
      var val = p.get(s.variants.param);
      for (var i = 0; i < s.variants.opts.length; i++) {
        if (s.variants.opts[i].key === val) ui.variant[s.key] = val;
      }
    });
    // Contributions travel in the link too, so a shared result keeps the
    // scenario the sender actually built.
    F.shelters.forEach(function (s) {
      var v = parseInt(p.get(s.key), 10);
      if (isFinite(v) && v > 0) ui.contrib[s.key] = clamp(v, 0, shelterMax(s));
    });
  }

  function writeURL() {
    var p = new URLSearchParams();
    p.set('income', String(ui.gross));
    p.set('status', ui.status);
    p.set('state', ui.state);
    F.shelters.forEach(function (s) {
      var v = ui.contrib[s.key] || 0;
      if (v > 0) p.set(s.key, String(v));
      // Persist a non-default variant only when it's actually in effect.
      if (s.variants && variantActive(s)) {
        var cur = currentVariant(s);
        if (cur.key !== s.variants.opts[0].key) p.set(s.variants.param, cur.key);
      }
    });
    if (ui.ageBand !== 'u50') p.set('age', ui.ageBand);
    Object.keys(ITM_KEYS).forEach(function (k) {
      if (ui.itm[k] > 0) p.set(ITM_KEYS[k], String(ui.itm[k]));
    });
    if (ui.ret.ss !== 30000) p.set('ss', String(ui.ret.ss));
    if (ui.ret.other !== 40000) p.set('oi', String(ui.ret.other));
    history.replaceState(null, '', location.pathname + '?' + p.toString());
  }

  /* ---------------------------------------------------------------- render */

  var el = {};

  function buildControls() {
    // Quick picks
    el.quickpicks.innerHTML = QUICKPICKS.map(function (v) {
      return '<button type="button" class="chip" data-income="' + v + '" aria-pressed="false">$'
        + (v / 1000) + 'k</button>';
    }).join('');

    // Filing status
    el.status.innerHTML = STATUSES.map(function (s) {
      return '<button type="button" class="seg" role="radio" data-status="' + s.key
        + '" aria-checked="false">' + esc(s.label) + '</button>';
    }).join('');

    // States, alphabetical by display name
    var codes = Object.keys(S).sort(function (a, b) {
      return S[a].name.localeCompare(S[b].name);
    });
    if (codes.indexOf(ui.state) === -1 && codes.length) ui.state = codes[0];
    el.state.innerHTML = codes.map(function (c) {
      return '<option value="' + c + '">' + esc(S[c].name) + '</option>';
    }).join('');

    // Bonus amounts
    el.bonusAmounts.innerHTML = F.bonusOptions.map(function (v) {
      return '<button type="button" class="chip" data-bonus="' + v + '" aria-pressed="false">'
        + money(v) + '</button>';
    }).join('');

    // Raise amounts
    el.raiseAmts.innerHTML = RAISE_AMOUNTS.map(function (v) {
      return '<button type="button" class="raise__amt" data-raise="' + v
        + '" aria-pressed="false">+' + money(v) + '</button>';
    }).join('');
  }

  function syncControls() {
    el.income.value = ui.gross.toLocaleString('en-US');
    Array.prototype.forEach.call(el.quickpicks.children, function (b) {
      b.setAttribute('aria-pressed', String(+b.dataset.income === ui.gross));
    });
    Array.prototype.forEach.call(el.status.children, function (b) {
      var on = b.dataset.status === ui.status;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    el.state.value = ui.state;
    Array.prototype.forEach.call(el.raiseAmts.children, function (b) {
      b.setAttribute('aria-pressed', String(+b.dataset.raise === ui.raise));
    });
    Array.prototype.forEach.call(el.bonusAmounts.children, function (b) {
      b.setAttribute('aria-pressed', String(+b.dataset.bonus === ui.bonus));
    });
  }

  function renderHeadline(r) {
    /* FIX #1 — like-for-like. Federal effective sits next to federal
       marginal; the all-in rate is reported separately and labelled. */
    el.fedEff.textContent = pct(r.fedEffective);
    el.fedMarg.textContent = pct(r.fedMarginal, 0);
    el.allIn.textContent = pct(r.allInEffective);

    var gap = r.fedMarginal - r.fedEffective;
    if (r.federal.excluded) {
      el.gapnote.innerHTML = 'Your federal rate is <b>0%</b> because, as a bona fide Puerto Rico '
        + 'resident, your PR-source wages are excluded from US federal income tax (IRC §933). '
        + 'Puerto Rico taxes them instead — that’s your all-in rate below — and FICA still applies.';
    } else if (r.gross <= 0) {
      el.gapnote.innerHTML = 'Enter an income above to see your rates.';
    } else if (gap < 0.5) {
      el.gapnote.innerHTML = 'At this income your effective and marginal federal rates are close, '
        + 'because nearly all of your taxable income sits in a single bracket.';
    } else {
      el.gapnote.innerHTML = 'You sit in the <b>' + pct(r.fedMarginal, 0) + ' bracket</b>, but you pay '
        + '<b>' + pct(r.fedEffective) + '</b> of your income in federal tax — a gap of <b>'
        + pct(gap) + '</b>. That gap is the standard deduction plus every lower bracket your income '
        + 'passed through on the way up.';
    }

    // Split bar
    var segs = [
      { k: 'Federal', v: r.federal.tax, c: 'var(--c-federal)' },
      { k: 'FICA',    v: r.fica.tax,    c: 'var(--c-fica)' },
      { k: r.state.none ? 'State' : r.state.name, v: r.state.tax, c: 'var(--c-state)' },
      { k: 'Take-home', v: r.takeHome, c: 'var(--take)' }
    ].filter(function (s) { return s.v > 0; });

    var g = r.gross || 1;
    el.splitbar.innerHTML = segs.map(function (s) {
      return '<div class="splitbar__seg" style="width:' + (s.v / g * 100).toFixed(3)
        + '%;background:' + s.c + '"></div>';
    }).join('');
    el.splitkey.innerHTML = segs.map(function (s) {
      return '<span><i style="background:' + s.c + '"></i>' + esc(s.k) + ' ' + money(s.v) + '</span>';
    }).join('');
  }

  function renderBreakdown(r) {
    var g = r.gross || 1;
    var cards = [
      { cls: 'bd--federal', name: 'Federal income tax',
        sub: r.federal.excluded ? 'Excluded — IRC §933' : 'Progressive brackets', amt: r.federal.tax },
      { cls: 'bd--fica',    name: 'FICA', sub: 'Social Security + Medicare', amt: r.fica.tax },
      { cls: 'bd--state',   name: (r.state.none ? 'State income tax' : r.state.name + ' tax'),
        sub: r.state.none ? 'No state income tax' : 'State income tax', amt: r.state.tax },
      { cls: 'bd--total',   name: 'Total tax', sub: 'All three combined', amt: r.totalTax },
      { cls: 'bd--take',    name: 'Take-home pay', sub: 'What actually reaches you', amt: r.takeHome, isTake: true }
    ];
    el.breakdownCards.innerHTML = cards.map(function (c) {
      return '<div class="bd ' + c.cls + '">'
        + '<div class="bd__name">' + esc(c.name) + '</div>'
        + '<div class="bd__sub">' + esc(c.sub) + '</div>'
        + '<div class="bd__amt num">' + money(c.amt) + '</div>'
        + '<div class="bd__pct num">' + pct(c.amt / g * 100) + (c.isTake ? ' of gross' : ' effective') + '</div>'
        + '</div>';
    }).join('');
  }

  var BR_COLORS = { 0.10: '#E9DFF7', 0.12: '#D2BEF0', 0.22: '#B292E4',
                    0.24: '#8759CC', 0.32: '#6D3A9E', 0.35: '#4E2470', 0.37: '#2E1140' };
  // FIX #16 — dark text on the pale fills, white only on the dark ones.
  // Every pairing below clears WCAG AA for normal text.
  var BR_INK = { 0.10: '#2E1140', 0.12: '#2E1140', 0.22: '#221033',
                 0.24: '#FFFFFF', 0.32: '#FFFFFF', 0.35: '#FFFFFF', 0.37: '#FFFFFF' };

  function renderBrackets(r) {
    // Puerto Rico: no US federal tax, so the federal bracket table would be a
    // misleading row of zeros. Swap in the §933 explanation instead.
    if (el.brkPr) el.brkPr.hidden = !r.federal.excluded;
    if (el.brkCard) el.brkCard.hidden = !!r.federal.excluded;
    if (r.federal.excluded) return;

    var rows = r.federal.rows;
    var used = rows.filter(function (b) { return b.amount > 0; });
    var taxable = r.federal.taxable;

    /* FIX #15 — width is strictly (dollars in this bracket / total taxable),
       so a $8,500 sliver renders as a $8,500 sliver. */
    el.fillTrack.innerHTML = used.map(function (b) {
      var w = taxable > 0 ? (b.amount / taxable * 100) : 0;
      var label = w >= 9 ? pct(b.rate * 100, 0) : '';
      return '<div class="fill__seg" style="width:' + w.toFixed(3) + '%;background:'
        + BR_COLORS[b.rate] + ';color:' + BR_INK[b.rate] + '" title="'
        + pct(b.rate * 100, 0) + ' on ' + money(b.amount) + '">' + label + '</div>';
    }).join('') || '<div class="fill__seg" style="width:100%;background:var(--bg-alt);color:var(--ink-3)">No taxable income</div>';

    el.fillMax.textContent = money(taxable) + ' taxable';
    el.fillCap.innerHTML = 'Your ' + money(r.gross) + ' gross, minus the '
      + money(r.federal.standardDeduction) + ' standard deduction, leaves <b>'
      + money(taxable) + '</b> of taxable income. Segment widths are proportional to the dollars taxed in each bracket.';

    el.brkBody.innerHTML = rows.map(function (b) {
      var empty = b.amount <= 0;
      var top = b.max === Infinity ? 'and up' : money(b.max);
      var range = b.max === Infinity ? money(b.min) + '+' : money(b.min) + ' – ' + top;
      var isTop = !empty && b.rate === r.federal.marginal;
      return '<tr' + (empty ? ' class="is-empty"' : '') + '>'
        + '<td><span class="swatch" style="background:' + BR_COLORS[b.rate] + '"></span>' + range
        + (isTop ? '<span class="brk__here">your bracket</span>' : '') + '</td>'
        + '<td class="num">' + pct(b.rate * 100, 0) + '</td>'
        + '<td class="r num">' + (empty ? '—' : money(b.amount)) + '</td>'
        + '<td class="r num">' + (empty ? '—' : money(b.tax)) + '</td>'
        + '</tr>';
    }).join('');

    el.brkTotal.textContent = money(r.federal.tax);
    el.brkSource.innerHTML = '2026 brackets and the ' + money(r.federal.standardDeduction)
      + ' standard deduction per <a href="https://www.irs.gov/pub/irs-drop/rp-25-32.pdf" rel="noopener">IRS Rev. Proc. 2025-32</a>. Ordinary income only.';
  }

  function renderRaise(r) {
    var amt = ui.raise;
    var after = compute(r.gross + amt, ui.status, ui.state, ui.contrib);
    var extraTax = after.totalTax - r.totalTax;
    var keep = amt - extraTax;
    var effRate = amt > 0 ? (extraTax / amt) * 100 : 0;

    el.raiseGross.textContent = '+' + money(amt);
    el.raiseTax.textContent = '−' + money(extraTax);
    el.raiseKeep.textContent = '+' + money(keep);

    var newBracket = after.fedMarginal > r.fedMarginal;
    el.raiseVerdict.innerHTML = 'On the next ' + money(amt) + ' you earn, you keep <b>'
      + money(keep) + '</b> — that\'s ' + pct(100 - effRate) + ' of it. The combined bite is '
      + pct(effRate) + ' (federal ' + pct(r.fedMarginal, 0) + ', FICA, and state). '
      + (newBracket
          ? 'This raise does push part of your income into the ' + pct(after.fedMarginal, 0)
            + ' bracket — but <b>only the dollars above the threshold</b> are taxed at that rate. '
            + 'Your earlier income is untouched, and your take-home still goes up.'
          : 'A raise never costs you money. Only the new dollars are taxed at the higher rate, and you always keep the majority of them.');
  }

  function renderWithholding(r) {
    /* The honest contrast: the rate people quote (their all-in marginal rate)
       versus the rate they actually pay (all-in effective). */
    el.whFeels.textContent = pct(r.allInMarginal);
    el.whReal.textContent = pct(r.allInEffective);

    var perCheck = F.averageRefund / 26;
    el.whRefund.innerHTML = 'The average federal refund is about <b>' + money(F.averageRefund)
      + '</b>. That is not a windfall — it is money you overpaid during the year and lent to the '
      + 'Treasury at 0% interest. Spread across 26 pay periods it is roughly <b>' + money(perCheck)
      + ' per paycheck</b> you could have had all along. Adjusting your W-4 does not change what you '
      + 'owe; it changes when you get it.';
  }

  /* Percentage method: flat rate on the bonus, with the mandatory top rate
     applying to any portion above the $1M supplemental threshold. */
  function percentageMethodWithholding(bonus) {
    var low = Math.min(bonus, F.supplementalThreshold);
    var high = Math.max(0, bonus - F.supplementalThreshold);
    return low * F.supplementalWithholdingRate + high * F.supplementalWithholdingRateHigh;
  }

  /* Aggregate method, per the IRS annualised procedure: add the bonus to one
     regular paycheck, annualise that combined cheque as though every period
     looked like it, work out the withholding for the period, then subtract
     what the regular paycheck alone would have had withheld. The remainder is
     taken from the bonus — and because annualising briefly pretends you earn a
     six-figure multiple of your salary, it can land far above 22%. */
  function aggregateMethodWithholding(gross, bonus, status) {
    var periods = F.payPeriodsPerYear;
    var annualisedCombined = gross + bonus * periods;
    var taxCombined = federal(annualisedCombined, status).tax;
    var taxNormal = federal(gross, status).tax;
    return Math.max(0, (taxCombined - taxNormal) / periods);
  }

  function renderBonus(r) {
    var bonus = ui.bonus;

    /* The true cost of the bonus is incremental, not the marginal rate times
       the amount: a big bonus can span brackets, and it can also push you past
       the Social Security wage base so the FICA on it drops. Computing the
       whole return with and without the bonus handles both correctly. */
    var withBonus = compute(r.gross + bonus, ui.status, ui.state, ui.contrib);
    var fedActual = withBonus.federal.tax - r.federal.tax;
    var ficaOnBonus = withBonus.fica.tax - r.fica.tax;
    var stateOnBonus = withBonus.state.tax - r.state.tax;

    var fedPct = percentageMethodWithholding(bonus);
    var fedAgg = aggregateMethodWithholding(r.gross, bonus, ui.status);

    var rateOf = function (n) { return pct(bonus > 0 ? n / bonus * 100 : 0); };
    var stateRow = r.state.none ? ''
      : row(r.state.name + ' · ' + rateOf(stateOnBonus), '−' + money(stateOnBonus));

    el.bonusFlatRate.textContent = pct(F.supplementalWithholdingRate * 100, 0);

    el.bonusWithheld.innerHTML =
        row('Bonus', money(bonus))
      + row('Federal withheld · ' + rateOf(fedPct), '−' + money(fedPct))
      + row('FICA', '−' + money(ficaOnBonus))
      + stateRow
      + row('Lands in your account', money(bonus - fedPct - ficaOnBonus - stateOnBonus), true);

    el.bonusAggregate.innerHTML =
        row('Bonus', money(bonus))
      + row('Federal withheld · ' + rateOf(fedAgg), '−' + money(fedAgg))
      + row('FICA', '−' + money(ficaOnBonus))
      + stateRow
      + row('Lands in your account', money(bonus - fedAgg - ficaOnBonus - stateOnBonus), true);

    el.bonusActual.innerHTML =
        row('Bonus', money(bonus))
      + row('Federal · ' + rateOf(fedActual), '−' + money(fedActual))
      + row('FICA', '−' + money(ficaOnBonus))
      + stateRow
      + row('Actually yours', money(bonus - fedActual - ficaOnBonus - stateOnBonus), true);

    // The verdict compares the WORST-LOOKING method against the truth, because
    // that gap is what people actually experience and misread as extra tax.
    var worst = Math.max(fedPct, fedAgg);
    var worstName = fedAgg > fedPct ? 'aggregate' : 'percentage';
    var over = worst - fedActual;

    var verdict;
    if (over > 25) {
      verdict = 'Under the ' + worstName + ' method your employer would hold back <b>'
        + money(worst) + '</b> in federal tax, but this bonus only really costs you <b>'
        + money(fedActual) + '</b> in federal tax — ' + rateOf(fedActual) + ' of it. That is <b>'
        + money(over) + ' of your own money</b> sitting with the Treasury until you file — not tax, '
        + 'just timing.';
    } else if (over < -25) {
      verdict = 'Both methods withhold <em>less</em> than this bonus actually costs you, because it is '
        + 'taxed at ' + rateOf(fedActual) + ' — above the flat supplemental rate. Expect to '
        + 'owe roughly <b>' + money(-over) + '</b> more when you file — worth setting aside now.';
    } else {
      verdict = 'At your income the withholding lands close to what the bonus actually costs, so there '
        + 'is little to true up. The bonus was never taxed at a special rate — it is ordinary income.';
    }
    el.bonusVerdict.innerHTML = verdict;

    function row(label, val, sum) {
      return '<div class="ledger__row' + (sum ? ' ledger__row--sum' : '') + '"><span>'
        + esc(label) + '</span><b class="num">' + val + '</b></div>';
    }
  }

  /* ------------------------------------------- interactive shelter panel */

  /* A shelter may offer a variant toggle (HSA self/family, 401(k) & IRA
     one/both spouses). Some variants only apply to certain filing statuses. */
  function variantActive(s) {
    return s.variants && (!s.variants.mfjOnly || ui.status === 'mfj');
  }
  function currentVariant(s) {
    if (!s.variants) return null;
    if (!variantActive(s)) return s.variants.opts[0];   // forced to the base option
    var key = ui.variant[s.key] || s.variants.opts[0].key;
    for (var i = 0; i < s.variants.opts.length; i++) {
      if (s.variants.opts[i].key === key) return s.variants.opts[i];
    }
    return s.variants.opts[0];
  }
  function isBothSpouses(s) {
    return s.perSpouse && variantActive(s) && currentVariant(s).key === 'both';
  }
  function ageMin() {
    for (var i = 0; i < F.ageBands.length; i++) {
      if (F.ageBands[i].key === ui.ageBand) return F.ageBands[i].min;
    }
    return 0;
  }

  /* Compose the ceiling from three independent facts: the age band (catch-up
     starts at 50 for retirement accounts, 55 for the HSA), whether it's an HSA
     family plan, and whether both spouses contribute (retirement only). */
  function shelterMax(s) {
    if (s.key === 'hsa') {
      var base = ui.variant.hsa === 'family' ? s.maxAlt : s.max;
      return base + (ageMin() >= s.catchUpAge ? s.catchUp : 0);   // +$1,000 at 55
    }
    // 401(k) / IRA: catch-up raises the per-person cap; both spouses double it.
    var perPerson = (s.catchUpAge && ageMin() >= s.catchUpAge) ? s.catchUp : s.max;
    return perPerson * (isBothSpouses(s) ? 2 : 1);
  }
  function maxLabel(s) {
    var v = currentVariant(s);
    return money(shelterMax(s)) + (v && v.suffix ? ' ' + v.suffix : '');
  }

  function buildShelter() {
    // Global age-band control — catch-up contributions raise several limits at
    // once (401k/IRA at 50, HSA at 55).
    var ageCtl = '<div class="sh__age">'
      + '<span class="sh__agelabel">Contributor age</span>'
      + '<div class="sh__cov" id="sh-age" role="group" aria-label="Contributor age band">'
      + F.ageBands.map(function (a) {
          return '<button type="button" class="sh__covbtn" data-age="' + a.key + '"'
            + ' aria-pressed="' + (a.key === ui.ageBand) + '">' + esc(a.label) + '</button>';
        }).join('')
      + '</div></div>';

    el.shelterControls.innerHTML = ageCtl + F.shelters.map(function (s) {
      var max = shelterMax(s);
      var toggle = s.variants
        ? '<div class="sh__cov" id="shvar-' + s.key + '" role="group" aria-label="' + esc(s.name) + ' option">'
          + s.variants.opts.map(function (o) {
              return '<button type="button" class="sh__covbtn" data-opt="' + o.key + '"'
                + ' aria-pressed="' + (o.key === (ui.variant[s.key] || s.variants.opts[0].key)) + '">'
                + esc(o.label) + '</button>';
            }).join('')
          + '</div>'
        : '';
      return '<div class="sh">'
        + '<div class="sh__top">'
        +   '<span class="sh__name">' + esc(s.name) + '</span>'
        +   (s.savesFica ? '<span class="sh__fica">skips FICA too</span>' : '')
        +   '<span class="sh__val num" id="shv-' + s.key + '">$0</span>'
        + '</div>'
        + '<p class="sh__blurb">' + esc(s.blurb) + '</p>'
        + toggle
        // step 50, not 100, so every limit (incl. the $8,750 family HSA) is
        // exactly reachable by dragging.
        + '<input type="range" class="sh__slider" id="shs-' + s.key + '"'
        +   ' min="0" max="' + max + '" step="50" value="0"'
        +   ' aria-label="' + esc(s.name) + ' annual contribution"'
        +   ' aria-valuetext="$0 of ' + money(max) + '">'
        + '<div class="sh__scale"><span>$0</span>'
        +   '<span class="sh__saves" id="shx-' + s.key + '"></span>'
        +   '<span id="shmax-' + s.key + '">' + maxLabel(s) + '</span></div>'
        + '</div>';
    }).join('');

    F.shelters.forEach(function (s) {
      $('shs-' + s.key).addEventListener('input', function (e) {
        ui.contrib[s.key] = +e.target.value;
        render();
      });
      if (!s.variants) return;
      $('shvar-' + s.key).addEventListener('click', function (e) {
        var b = e.target.closest('[data-opt]'); if (!b) return;
        ui.variant[s.key] = b.dataset.opt;
        updateShelterToggles();   // clamps and resizes the slider
        render();
      });
    });

    $('sh-age').addEventListener('click', function (e) {
      var b = e.target.closest('[data-age]'); if (!b) return;
      ui.ageBand = b.dataset.age;
      Array.prototype.forEach.call(this.children, function (x) {
        x.setAttribute('aria-pressed', String(x.dataset.age === ui.ageBand));
      });
      updateShelterToggles();   // catch-ups change several ceilings at once
      render();
    });
  }

  // Keep every slider's ceiling and label in sync, plus variant toggle state.
  // Runs whenever anything that moves a ceiling changes — a variant, the age
  // band, or filing status. Age affects non-variant maths too, so this touches
  // every slider, not only the ones with toggles.
  function updateShelterToggles() {
    F.shelters.forEach(function (s) {
      if (s.variants) {
        var active = variantActive(s);
        var grp = $('shvar-' + s.key);
        if (grp) grp.hidden = !active;
        // A hidden toggle (e.g. "both spouses" when not MFJ) must not keep a
        // stale higher setting — reset it to the base option.
        if (!active) ui.variant[s.key] = s.variants.opts[0].key;
        if (grp) {
          var cur = currentVariant(s).key;
          Array.prototype.forEach.call(grp.children, function (b) {
            b.setAttribute('aria-pressed', String(b.dataset.opt === cur));
          });
        }
      }
      var max = shelterMax(s);
      if ((ui.contrib[s.key] || 0) > max) ui.contrib[s.key] = max;   // clamp overshoot
      var slider = $('shs-' + s.key);
      if (slider) { slider.max = max; slider.value = ui.contrib[s.key] || 0; }
      var lbl = $('shmax-' + s.key);
      if (lbl) lbl.textContent = maxLabel(s);
    });
    // Keep the age buttons in step too (e.g. hydrated from a shared link).
    var ageGrp = $('sh-age');
    if (ageGrp) Array.prototype.forEach.call(ageGrp.children, function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.age === ui.ageBand));
    });
  }

  function syncShelterSliders() {
    F.shelters.forEach(function (s) {
      var input = $('shs-' + s.key);
      if (input) input.value = ui.contrib[s.key] || 0;
    });
  }

  function renderShelter(r) {
    var base = compute(ui.gross, ui.status, ui.state, {});   // nothing sheltered
    var contributed = r.contributed;
    var taxSaved = base.totalTax - r.totalTax;
    var cost = contributed - taxSaved;                        // real hit to cash
    var perDollar = contributed > 0 ? cost / contributed : 1;

    el.shContrib.textContent = money(contributed);
    el.shSaved.textContent = money(taxSaved);   // label already says "falls by"
    el.shCost.textContent = money(cost);
    el.shPerDollar.textContent = '$' + perDollar.toFixed(2);
    el.shRateBefore.textContent = pct(base.allInEffective);
    el.shRateAfter.textContent = pct(r.allInEffective);

    // Per-slider readout: current amount, and what that slider alone saves.
    F.shelters.forEach(function (s) {
      var amt = ui.contrib[s.key] || 0;
      $('shv-' + s.key).textContent = money(amt);
      var slider = $('shs-' + s.key);
      slider.setAttribute('aria-valuetext', money(amt) + ' of ' + money(shelterMax(s)));
      // Marginal value of this vehicle: income-tax rate, plus FICA if it qualifies.
      var rate = (r.fedMarginal / 100) + r.state.marginal + (s.savesFica ? r.fica.marginal : 0);
      $('shx-' + s.key).textContent = amt > 0
        ? 'saves ' + money(amt * rate)
        : pct(rate * 100, 0) + ' back on every dollar';
    });

    if (contributed <= 0) {
      el.shVerdict.innerHTML = 'Drag a slider and watch the two numbers above move apart. '
        + 'The gap between them is the point.';
    } else {
      var bracketDrop = r.fedMarginal < base.fedMarginal;
      el.shVerdict.innerHTML = 'You would move <b>' + money(contributed) + '</b> into your own '
        + 'accounts, and it would cost you only <b>' + money(cost) + '</b> of spending money. '
        + 'The other <b>' + money(taxSaved) + '</b> is tax you simply do not pay.'
        + (bracketDrop
            ? ' This also drops your top federal bracket from ' + pct(base.fedMarginal, 0)
              + ' to <b>' + pct(r.fedMarginal, 0) + '</b>.'
            : '');
    }

    // Honest disclosure of what the panel assumes.
    var stMeta = S[ui.state] || {};
    var conf = stMeta.pretaxConformity || {};
    var nonConforming = F.shelters.filter(function (s) { return conf[s.key] === false; });
    el.shFine.innerHTML = '2026 limits, including age-50 catch-ups (age 55 for the HSA). '
      + 'Not modelled: the larger 401(k) “super catch-up” for ages 60–63, employer matches, '
      + 'IRA deduction phase-outs, and eligibility rules. For a couple, each spouse’s HSA '
      + 'catch-up must go in their own account.'
      + (nonConforming.length
          ? ' <b style="color:#F0B27A">' + esc(stMeta.name) + ' taxes '
            + nonConforming.map(function (s) { return esc(s.short); }).join(' and ')
            + ' contributions anyway</b>, so the state saving is excluded above.'
          : '');
  }

  /* --------------------------------------- Social Security / retirement */

  // The IRS provisional-income worksheet: how much of a benefit is taxable.
  function taxableSocialSecurity(ss, otherIncome, status) {
    var SS = F.socialSecurity;
    var base1 = SS.base1[status], base2 = SS.base2[status];
    var pi = otherIncome + 0.5 * ss;              // provisional income (muni interest omitted)
    var halfGap = 0.5 * (base2 - base1);
    var taxable;
    if (pi <= base1) taxable = 0;
    else if (pi <= base2) taxable = Math.min(0.5 * ss, 0.5 * (pi - base1));
    else taxable = Math.min(0.85 * ss, 0.85 * (pi - base2) + Math.min(0.5 * ss, halfGap));
    return clamp(taxable, 0, 0.85 * ss);
  }

  // Would a given state tax YOUR Social Security, given your income? A state can
  // only tax the portion the IRS already taxes, and only above its own income
  // threshold — so if nothing is federally taxable, nowhere taxes it.
  function ssTaxedForYou(code, agi, status, federallyTaxable) {
    var rule = F.socialSecurity.taxingStates[code];
    if (!rule || federallyTaxable <= 0) return false;
    if (rule.kind === 'age65') return false;              // assume a 65+ retiree → exempt
    if (rule.kind === 'federalConform') return true;      // taxes whatever the IRS taxes
    var key = (status === 'mfj') ? 'mfj' : 'single';      // hoh/mfs use the single threshold
    return agi > rule.exemptBelow[key];
  }

  function renderRetirement() {
    var status = ui.status;
    var ss = ui.ret.ss, other = ui.ret.other;
    var taxable = taxableSocialSecurity(ss, other, status);
    var pct = ss > 0 ? taxable / ss * 100 : 0;
    var agi = other + taxable;                            // federal AGI incl. taxable SS

    el.retStatus.textContent = statusLabel(status);
    el.retTaxable.textContent = money(taxable);
    el.retTaxablePct.textContent = ss > 0 ? pct.toFixed(0) + '% of your benefit' : '';

    // Which tier, in plain terms.
    if (taxable <= 0) {
      el.retTier.innerHTML = '<span class="ret__badge ret__badge--go">None of it is taxed</span> '
        + 'Your income is low enough that Social Security is entirely tax-free federally. At most '
        + '<b>85%</b> of a benefit is ever taxable — never the whole thing.';
    } else if (pct < 84.9) {
      el.retTier.innerHTML = '<span class="ret__badge">Partly taxed</span> '
        + '<b>' + money(taxable) + '</b> of your <b>' + money(ss) + '</b> benefit counts as taxable '
        + 'income — the rest is tax-free. The taxable share climbs with your other income, capping at 85%.';
    } else {
      el.retTier.innerHTML = '<span class="ret__badge">At the 85% cap</span> '
        + 'You’re above the top threshold, so the most that can ever be taxed — <b>85%</b>, or '
        + money(taxable) + ' — is taxable. The other 15% stays tax-free no matter how high your income goes.';
    }

    // The "tax torpedo" — an extra dollar of income can make more SS taxable.
    var bump = taxableSocialSecurity(ss, other + 1000, status) - taxable;
    if (bump > 1 && taxable < 0.849 * ss) {
      el.retTorpedo.hidden = false;
      el.retTorpedo.innerHTML = 'Watch the “tax torpedo”: taking <b>$1,000</b> more from a retirement '
        + 'account here makes <b>' + money(bump) + '</b> more of your Social Security taxable too — so that '
        + '$1,000 is taxed as if it were about <b>' + money(1000 + bump) + '</b>. It’s why the order you tap '
        + 'accounts in retirement matters.';
    } else {
      el.retTorpedo.hidden = true;
    }

    // State panel — the "where to retire" view.
    var taxing = F.socialSecurity.taxingStates;
    var codes = Object.keys(taxing);
    var hitsYou = 0;
    el.retGrid.innerHTML = codes.map(function (c) {
      var taxed = ssTaxedForYou(c, agi, status, taxable);
      if (taxed) hitsYou++;
      return '<div class="retst ' + (taxed ? 'retst--tax' : 'retst--safe') + '">'
        + '<div class="retst__top"><b>' + esc(S[c].name) + '</b>'
        + '<span class="retst__badge">' + (taxed ? 'taxes yours' : 'you’re exempt') + '</span></div>'
        + '<p class="retst__note">' + esc(taxing[c].note) + '</p>'
        + '</div>';
    }).join('');

    var yourState = S[ui.state] || {};
    var yourStateTaxes = !!taxing[ui.state];
    // Name the current state only when it's a real US state/DC (not Puerto Rico).
    var namePart = (ui.state !== 'PR' && yourState.name) ? ', including your current state, ' + esc(yourState.name) : '';
    if (taxable <= 0) {
      el.retStatessub.innerHTML = 'Since none of your benefit is taxable federally, <b>no state taxes it either</b> — '
        + 'there’s nothing to tax. The 8 states below only tax the federally-taxable portion.';
    } else if (hitsYou === 0) {
      el.retStatessub.innerHTML = 'At your income, <b>none of these 8 would tax your Social Security</b> — you fall under '
        + 'each one’s exemption. And the other 42 states plus DC never tax it at all' + namePart + '.';
    } else {
      el.retStatessub.innerHTML = 'At your income, <b>' + hitsYou + ' of these 8</b> would tax part of your '
        + 'Social Security (shown in amber). The other 42 states plus DC never tax it'
        + (yourStateTaxes ? ' — but your current state, ' + esc(yourState.name) + ', is one that can.' : namePart + '.');
    }

    el.retSource.innerHTML = 'Federal tiers per the IRS Social Security Benefits Worksheet (Pub. 915) — thresholds '
      + 'unchanged since the 1980s–90s and not inflation-indexed. State treatment reflects 2026 law; several taxing '
      + 'states index their thresholds yearly, so check your state’s revenue department before relying on a close call. '
      + 'Assumes you’re at full retirement age; excludes tax-exempt interest and the 2026 senior deduction.';
  }

  /* ------------------------------------------- should-you-itemize tool */

  var ITM_KEYS = { prop: 'pt', mortgage: 'mi', charity: 'ch', medical: 'med' };

  function renderItemize(r) {
    // The standard-vs-itemized choice is a US federal one; a Puerto Rico
    // resident's PR-source wages aren't on a federal return, so hide it.
    setSectionVisible('itemize', !r.federal.excluded);
    if (r.federal.excluded) return;

    var I = F.itemize, status = ui.status;
    var agi = Math.max(0, r.gross - r.shelter.incomeFed);   // approx AGI (after pre-tax)
    var stateIncomeTax = r.state.tax;
    var it = ui.itm;

    // SALT = state/local income tax (from the calculator) + property tax, capped.
    var saltPaid = stateIncomeTax + it.prop;
    var cap = I.saltCap[status];
    if (agi > I.saltThreshold[status]) {
      cap = Math.max(I.saltFloor[status], cap - I.saltReduction * (agi - I.saltThreshold[status]));
    }
    var salt = Math.min(saltPaid, cap);
    var saltCapped = saltPaid > cap + 0.5;

    // Charitable: only gifts above 0.5% of AGI are deductible (new for 2026).
    var charFloor = I.charitableFloorRate * agi;
    var charDed = Math.max(0, it.charity - charFloor);
    // Medical: only above 7.5% of AGI.
    var medFloor = I.medicalFloorRate * agi;
    var medDed = Math.max(0, it.medical - medFloor);

    var itemized = salt + it.mortgage + charDed + medDed;
    var standard = F.standardDeduction[status];
    var marg = r.fedMarginal / 100;
    var useItem = itemized > standard;
    var benefit = Math.max(0, itemized - standard) * marg;

    // Non-itemizers get an above-the-line charitable deduction (cash).
    var nonItemMax = I.charitableNonItemizer[status];
    var nonItemCharity = useItem ? 0 : Math.min(it.charity, nonItemMax);
    var nonItemBenefit = nonItemCharity * marg;

    // Prefill line — makes the integration visible.
    if (stateIncomeTax > 0) {
      el.itmPrefill.innerHTML = 'From the calculator above, your estimated <b>' + esc(r.state.name)
        + ' income tax is ' + money(stateIncomeTax) + '</b> — already counted in your state-and-local '
        + 'taxes (SALT) below. Add the rest of your deductible expenses:';
    } else {
      el.itmPrefill.innerHTML = 'You’re in a state with no income tax, so your SALT is just property tax '
        + '(you could instead deduct sales tax, which this tool doesn’t estimate). Add your expenses:';
    }

    el.itmStd.textContent = money(standard);
    el.itmTotal.textContent = money(itemized);
    el.itmColStd.classList.toggle('itemize__col--win', !useItem);
    el.itmColItem.classList.toggle('itemize__col--win', useItem);

    if (itemized <= 0) {
      el.itmVerdict.innerHTML = '<span class="itemize__badge">Take the standard deduction</span>';
    } else if (useItem) {
      el.itmVerdict.innerHTML = '<span class="itemize__badge itemize__badge--go">Itemize</span> '
        + 'Your <b>' + money(itemized) + '</b> in itemized deductions beats the <b>' + money(standard)
        + '</b> standard by ' + money(itemized - standard) + ' — worth about <b>' + money(benefit)
        + '</b> off your tax at your ' + pct(r.fedMarginal, 0) + ' marginal rate.';
    } else {
      el.itmVerdict.innerHTML = '<span class="itemize__badge">Take the standard deduction</span> '
        + 'Your itemized total (<b>' + money(itemized) + '</b>) is below the <b>' + money(standard)
        + '</b> standard, so the standard gives you more — and no receipts to keep.';
    }

    // Ledger: how the itemized total is built.
    var rows = [
      { label: 'State &amp; local taxes (SALT)' + (saltCapped ? ' — capped at ' + money(cap) : ''), v: salt },
      { label: 'Mortgage interest', v: it.mortgage },
      { label: 'Charitable gifts' + (it.charity > 0 && charFloor > 0 ? ' — after the ' + money(charFloor) + ' floor' : ''), v: charDed },
      { label: 'Medical' + (it.medical > 0 && medDed < it.medical ? ' — after the ' + money(medFloor) + ' floor' : ''), v: medDed }
    ];
    el.itmLedger.innerHTML = rows.map(function (x) {
      return '<li><span>' + x.label + '</span><b class="num">' + money(x.v) + '</b></li>';
    }).join('');

    // The one honest nudge: even non-itemizers can deduct some cash charity now.
    if (!useItem && nonItemCharity > 0) {
      el.itmNote.innerHTML = '<b>Even taking the standard deduction, you can still deduct ' + money(nonItemCharity)
        + '</b> of your cash gifts to charity — a new 2026 above-the-line deduction (up to '
        + money(nonItemMax) + '), worth about ' + money(nonItemBenefit) + ' to you. Everything here assumes '
        + '2026 rules; SALT is capped and phased down at high incomes, and the charitable and medical floors '
        + 'come off before anything is deductible.';
    } else {
      el.itmNote.innerHTML = 'Assumes 2026 rules. Your SALT cap is ' + money(cap) + ' ('
        + 'it phases down above ' + money(I.saltThreshold[status]) + ' of income). The first 0.5% of your '
        + 'income in charitable gifts and the first 7.5% in medical expenses aren’t deductible. Mortgage '
        + 'interest assumes debt within the $750,000 limit.';
    }
  }

  function renderLevers(r) {
    var marg = r.fedMarginal / 100;
    var margAll = marg + r.state.marginal; // deductions cut state tax too
    el.dedRateInline.textContent = pct(r.fedMarginal, 0);
    el.dcRate.textContent = pct(r.fedMarginal, 0);

    // Deduction vs credit visual (FIX #12)
    var dedValue = 2000 * margAll;
    var credValue = 2000;
    el.dcDedBar.style.width = clamp(dedValue / credValue * 100, 12, 100) + '%';
    el.dcDedBar.textContent = money(dedValue);
    el.dcCredBar.style.width = '100%';
    el.dcCredBar.textContent = money(credValue);
    el.dcDedNote.innerHTML = 'Worth only <b>' + money(dedValue) + '</b> to you — the deduction saves '
      + 'you tax at your marginal rate, not at face value. A filer in a lower bracket would save less.';

    el.chrStd.textContent = money(r.federal.standardDeduction);
    el.chrVal.textContent = money(1000 * margAll);

    // Deduction cards
    /* No savings figures here — the slider panel above owns those, and it
       accounts for FICA on cafeteria-plan money. Quoting a second, income-tax-
       only number down here would contradict it. These cards are the rulebook. */
    // Index shelters by key so the cards can quote the same numbers the
    // sliders use, rather than a second hardcoded copy.
    var shByKey = {};
    F.shelters.forEach(function (s) { shByKey[s.key] = s; });

    el.deductionCards.innerHTML = F.deductions.map(function (d) {
      var cap = d.capFrom ? d.capFrom(shByKey, money)
              : (typeof d.limit === 'function' ? d.limit(ui.status) : d.limit);
      return '<div class="lv">'
        + '<div class="lv__h">' + esc(d.name) + '</div>'
        + '<div class="lv__cap">' + esc(cap) + '</div>'
        + (d.applied ? '<span class="lv__badge">Already in your numbers</span>' : '')
        + '<p class="lv__body">' + d.body + '</p>'
        + '</div>';
    }).join('');

    el.dedSource.innerHTML = 'Contribution limits are for the 2026 tax year and assume a filer under 50. '
      + 'Catch-up amounts, phase-outs and eligibility vary with income and filing status — '
      + '<a href="#shelter">use the sliders above</a> to see what any of these is worth to you.';

    // Credit cards
    el.creditCards.innerHTML = F.credits.map(function (c) {
      return '<div class="lv">'
        + '<div class="lv__h">' + esc(c.name) + '</div>'
        + '<div class="lv__cap">' + esc(c.amount) + '</div>'
        + '<p class="lv__body">' + c.body + '</p>'
        + '</div>';
    }).join('');
  }

  /* ---------------------------------------------------------------- charts */

  function svgEl(name, attrs) {
    var n = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  function clearChart(svg) {
    // Keep <title>/<desc> for accessibility, drop the drawn layer.
    var old = svg.querySelector('g[data-layer]');
    if (old) old.remove();
    var g = svgEl('g', { 'data-layer': '1' });
    svg.appendChild(g);
    return g;
  }

  var CH = { w: 640, h: 320, l: 46, r: 14, t: 14, b: 34 };

  var chartResult = null;
  var chartsQueued = false;

  function scheduleCharts(r) {
    chartResult = r;
    if (chartsQueued) return;
    chartsQueued = true;
    var run = function () {
      chartsQueued = false;
      if (!chartResult) return;
      renderHistory(chartResult);
      renderCurve(chartResult);
    };
    if (window.requestAnimationFrame) {
      requestAnimationFrame(function () { requestAnimationFrame(run); });
    } else {
      setTimeout(run, 0);
    }
  }

  function renderHistory(r) {
    var svg = $('chart-history');
    var g = clearChart(svg);
    var pw = CH.w - CH.l - CH.r, ph = CH.h - CH.t - CH.b;
    var years = H.map(function (d) { return d.year; });
    var y0 = years[0], y1 = years[years.length - 1];
    var X = function (y) { return CH.l + (y - y0) / (y1 - y0) * pw; };
    var Y = function (v) { return CH.t + (1 - v / 100) * ph; };

    // gridlines
    [0, 25, 50, 75, 100].forEach(function (v) {
      g.appendChild(svgEl('line', { x1: CH.l, x2: CH.w - CH.r, y1: Y(v), y2: Y(v),
        stroke: 'rgba(255,255,255,.14)', 'stroke-width': 1 }));
      var t = svgEl('text', { x: CH.l - 9, y: Y(v) + 4, 'text-anchor': 'end',
        fill: '#9C90AC', 'font-size': 11, 'font-weight': 600 });
      t.textContent = pct(v, 0);
      g.appendChild(t);
    });

    // x labels
    H.filter(function (d, i) { return i % 3 === 0 || i === H.length - 1; }).forEach(function (d) {
      var t = svgEl('text', { x: X(d.year), y: CH.h - 10, 'text-anchor': 'middle',
        fill: '#9C90AC', 'font-size': 11, 'font-weight': 600 });
      t.textContent = d.year;
      g.appendChild(t);
    });

    // top statutory rate — red dashed, matching the legend
    var path = H.map(function (d, i) { return (i ? 'L' : 'M') + X(d.year) + ' ' + Y(d.rate); }).join(' ');
    g.appendChild(svgEl('path', { d: path, fill: 'none', stroke: '#F87171',
      'stroke-width': 2.4, 'stroke-dasharray': '7 5', 'stroke-linejoin': 'round' }));

    // your all-in effective rate — solid purple
    var yv = Y(r.allInEffective);
    g.appendChild(svgEl('line', { x1: CH.l, x2: CH.w - CH.r, y1: yv, y2: yv,
      stroke: '#C4B5FD', 'stroke-width': 2.6 }));
    var lbl = svgEl('text', { x: CH.l + 8, y: yv - 9, fill: '#C4B5FD', 'font-size': 12, 'font-weight': 800 });
    lbl.textContent = 'You: ' + pct(r.allInEffective) + ' all-in';
    g.appendChild(lbl);
  }

  var curveToken = 0;

  function renderCurve(r) {
    var token = ++curveToken;
    var svg = $('chart-curve');
    var g = clearChart(svg);
    var pw = CH.w - CH.l - CH.r, ph = CH.h - CH.t - CH.b;

    // Sample the real engine across the income range.
    var lo = 10000, hi = Math.max(300000, Math.ceil(r.gross * 1.4 / 50000) * 50000);
    var pts = [];
    var i = 0;

    function draw(pts) {
      if (token !== curveToken) return;
      g = clearChart(svg);

      /* FIX #2 — the axis maximum is a rounded, sane number derived from the
         data, capped at a rate an effective rate can plausibly reach. Labels are
         always whole percentages. */
      var peak = pts.reduce(function (m, p) { return Math.max(m, p.y); }, 0);
      peak = Math.max(peak, r.allInEffective);

      /* Pick a round step first, then snap the maximum to a multiple of it, so
         every gridline label is a whole, tidy percentage — never 8.75%. */
      var step = (peak + 3) <= 20 ? 5 : 10;
      var axisMax = clamp(Math.ceil((peak + 3) / step) * step, 15, 50);

      var X = function (v) { return CH.l + (v - lo) / (hi - lo) * pw; };
      var Y = function (v) { return CH.t + (1 - clamp(v, 0, axisMax) / axisMax) * ph; };

      for (var v = 0; v <= axisMax + 0.001; v += step) {
        g.appendChild(svgEl('line', { x1: CH.l, x2: CH.w - CH.r, y1: Y(v), y2: Y(v),
          stroke: 'rgba(255,255,255,.14)', 'stroke-width': 1 }));
        var t = svgEl('text', { x: CH.l - 9, y: Y(v) + 4, 'text-anchor': 'end',
          fill: '#9C90AC', 'font-size': 11, 'font-weight': 600 });
        t.textContent = pct(v, 0);     // never a raw float
        g.appendChild(t);
      }

      [lo, lo + (hi - lo) / 3, lo + 2 * (hi - lo) / 3, hi].forEach(function (v) {
        var t = svgEl('text', { x: X(v), y: CH.h - 10, 'text-anchor': 'middle',
          fill: '#9C90AC', 'font-size': 11, 'font-weight': 600 });
        t.textContent = '$' + Math.round(v / 1000) + 'k';
        g.appendChild(t);
      });

      var d = pts.map(function (p, idx) { return (idx ? 'L' : 'M') + X(p.x).toFixed(1) + ' ' + Y(p.y).toFixed(1); }).join(' ');
      g.appendChild(svgEl('path', { d: d + ' L' + X(hi) + ' ' + Y(0) + ' L' + X(lo) + ' ' + Y(0) + ' Z',
        fill: 'rgba(196,181,253,.14)', stroke: 'none' }));
      g.appendChild(svgEl('path', { d: d, fill: 'none', stroke: '#C4B5FD',
        'stroke-width': 2.6, 'stroke-linejoin': 'round' }));

      // "You are here"
      if (r.gross >= lo && r.gross <= hi) {
        var cx = X(r.gross), cy = Y(r.allInEffective);
        g.appendChild(svgEl('line', { x1: cx, x2: cx, y1: cy, y2: CH.t + ph,
          stroke: '#4ADE80', 'stroke-width': 1.5, 'stroke-dasharray': '4 4' }));
        g.appendChild(svgEl('circle', { cx: cx, cy: cy, r: 6, fill: '#4ADE80',
          stroke: '#1F0B2E', 'stroke-width': 2.5 }));
        var anchor = cx > CH.w - 130 ? 'end' : 'start';
        var t2 = svgEl('text', { x: cx + (anchor === 'end' ? -11 : 11), y: cy - 12,
          'text-anchor': anchor, fill: '#4ADE80', 'font-size': 12, 'font-weight': 800 });
        t2.textContent = 'You: ' + pct(r.allInEffective);
        g.appendChild(t2);
      }
    }

    function sample() {
      if (token !== curveToken) return;
      var end = Math.min(i + 12, 60);
      for (; i <= end; i++) {
        var inc = lo + (hi - lo) * (i / 60);
        pts.push({ x: inc, y: compute(inc, ui.status, ui.state, {}).allInEffective });
      }
      if (i <= 60) {
        setTimeout(sample, 0);
        return;
      }
      draw(pts);
    }

    sample();
  }

  /* ----------------------------------------------------------------- share */

  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.setAttribute('data-show', '1');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.toast.setAttribute('data-show', '0'); }, 2600);
  }

  function share() {
    writeURL();
    var r = compute(ui.gross, ui.status, ui.state, ui.contrib);
    var text = 'I earn ' + money(ui.gross) + ' and my real federal tax rate is '
      + pct(r.fedEffective) + ' — not the ' + pct(r.fedMarginal, 0) + ' bracket everyone quotes.';
    var url = location.href;
    if (navigator.share) {
      navigator.share({ title: "What's My Tax Rate?", text: text, url: url })
        .catch(function () { /* user dismissed */ });
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(function () {
        toast('Link copied — it includes your numbers');
      }, function () { toast('Could not copy link'); });
    }
  }

  /* --------------------------------------------------------------- wire up */

  function render() {
    var r = compute(ui.gross, ui.status, ui.state, ui.contrib);

    renderHeadline(r);
    renderBreakdown(r);
    renderBrackets(r);
    renderRaise(r);
    renderWithholding(r);
    renderBonus(r);
    renderShelter(r);
    renderItemize(r);
    renderRetirement();
    renderLevers(r);
    scheduleCharts(r);

    // Local-tax disclosure + provisional-data caution (FIX #17)
    var stMeta = S[ui.state] || { name: '—', notes: '' };
    var note = stMeta.notes || '';
    if (stMeta.provisional) {
      note += (note ? ' ' : '')
        + 'These 2026 figures are provisional — the state has not published final amounts yet.';
    }
    if (note) {
      el.localnoteText.textContent = note;
      el.localnote.hidden = false;
    } else {
      el.localnote.hidden = true;
    }

    /* Puerto Rico reshapes the page: reveal the Act 60 explainer, and hide the
       two sections that are specifically about US federal withholding — which
       PR-source wages are excluded from, so they'd only mislead. */
    var fedExcluded = !!stMeta.federalExcluded;
    setSectionVisible('act60', fedExcluded);
    setSectionVisible('withholding', !fedExcluded);
    setSectionVisible('bonuses', !fedExcluded);

    // Sticky mini bar
    el.miniCtx.textContent = money(ui.gross) + ' · ' + statusLabel(ui.status) + ' · ' + stMeta.name;
    el.miniEff.textContent = pct(r.fedEffective);
    el.miniMarg.textContent = pct(r.fedMarginal, 0);
    el.miniTake.textContent = money(r.takeHome);

    writeURL();
  }

  function statusLabel(k) {
    for (var i = 0; i < STATUSES.length; i++) if (STATUSES[i].key === k) return STATUSES[i].label;
    return k;
  }

  // Show/hide a whole section and its jump-nav link together, so the nav never
  // points at something that isn't there.
  function setSectionVisible(id, visible) {
    var sec = $(id);
    if (sec) sec.hidden = !visible;
    var links = document.querySelectorAll('.jump a[href="#' + id + '"], .footer a[href="#' + id + '"]');
    Array.prototype.forEach.call(links, function (a) {
      if (a.parentNode.tagName === 'LI') a.parentNode.hidden = !visible;
      else a.hidden = !visible;
    });
  }

  function setIncomeFromInput() {
    var raw = el.income.value.replace(/[^0-9]/g, '');
    var n = raw === '' ? 0 : parseInt(raw, 10);
    // FIX — hard cap, so the page can't render a nine-figure fantasy.
    ui.gross = clamp(isFinite(n) ? n : 0, 0, F.maxIncome);
    var caret = el.income.selectionStart;
    var before = el.income.value.length;
    el.income.value = ui.gross.toLocaleString('en-US');
    var after = el.income.value.length;
    try { el.income.setSelectionRange(caret + (after - before), caret + (after - before)); } catch (e) {}
    syncControls();
    render();
  }

  function init() {
    el = {
      income: $('income'), quickpicks: $('quickpicks'), status: $('status'), state: $('state'),
      localnote: $('localnote'), localnoteText: $('localnote-text'),
      fedEff: $('fed-eff'), fedMarg: $('fed-marg'), allIn: $('allin'), gapnote: $('gapnote'),
      splitbar: $('splitbar'), splitkey: $('splitkey'),
      raiseAmts: $('raise-amts'), raiseGross: $('raise-gross'), raiseTax: $('raise-tax'),
      raiseKeep: $('raise-keep'), raiseVerdict: $('raise-verdict'),
      breakdownCards: $('breakdown-cards'),
      fillTrack: $('fill-track'), fillMax: $('fill-max'), fillCap: $('fill-cap'),
      brkBody: $('brk-body'), brkTotal: $('brk-total'), brkSource: $('brk-source'),
      brkPr: $('brk-pr'), brkCard: $('brk-card'),
      whFeels: $('wh-feels'), whReal: $('wh-real'), whRefund: $('wh-refund'),
      bonusWithheld: $('bonus-withheld'), bonusAggregate: $('bonus-aggregate'),
      bonusActual: $('bonus-actual'), bonusVerdict: $('bonus-verdict'),
      bonusAmounts: $('bonus-amounts'), bonusFlatRate: $('bonus-flat-rate'),
      shelterControls: $('shelter-controls'), shContrib: $('sh-contrib'), shSaved: $('sh-saved'),
      shCost: $('sh-cost'), shPerDollar: $('sh-perdollar'), shVerdict: $('sh-verdict'),
      shRateBefore: $('sh-rate-before'), shRateAfter: $('sh-rate-after'), shFine: $('sh-fine'),
      itmPrefill: $('itm-prefill'), itmStd: $('itm-std'), itmTotal: $('itm-total'),
      itmVerdict: $('itm-verdict'), itmLedger: $('itm-ledger'), itmNote: $('itm-note'),
      itmColStd: $('itm-col-std'), itmColItem: $('itm-col-item'),
      itmProp: $('itm-salt-prop'), itmMortgage: $('itm-mortgage'), itmCharity: $('itm-charity'), itmMedical: $('itm-medical'),
      retSs: $('ret-ss'), retOther: $('ret-other'), retStatus: $('ret-status'),
      retTaxable: $('ret-taxable'), retTaxablePct: $('ret-taxable-pct'), retTier: $('ret-tier'),
      retTorpedo: $('ret-torpedo'), retGrid: $('ret-grid'), retStatessub: $('ret-statessub'), retSource: $('ret-source'),
      dedRateInline: $('ded-rate-inline'), dedSource: $('ded-source'), deductionCards: $('deduction-cards'),
      dcRate: $('dc-rate'), dcDedBar: $('dc-ded-bar'), dcCredBar: $('dc-cred-bar'), dcDedNote: $('dc-ded-note'),
      creditCards: $('credit-cards'), chrStd: $('chr-std'), chrVal: $('chr-val'),
      ministrip: $('ministrip'), miniCtx: $('mini-ctx'), miniEff: $('mini-eff'),
      miniMarg: $('mini-marg'), miniTake: $('mini-take'),
      toast: $('toast')
    };

    buildShelter();      // must exist before readURL clamps against slider maxima
    readURL();
    buildControls();
    syncControls();
    syncShelterSliders();
    updateShelterToggles();   // reflect a family-coverage link on load
    // Reflect any itemize / retirement inputs hydrated from the URL.
    [['prop', el.itmProp], ['mortgage', el.itmMortgage], ['charity', el.itmCharity], ['medical', el.itmMedical]]
      .forEach(function (pair) { pair[1].value = ui.itm[pair[0]] ? ui.itm[pair[0]].toLocaleString('en-US') : ''; });
    el.retSs.value = ui.ret.ss ? ui.ret.ss.toLocaleString('en-US') : '';
    el.retOther.value = ui.ret.other ? ui.ret.other.toLocaleString('en-US') : '';
    render();

    $('sh-max').addEventListener('click', function () {
      F.shelters.forEach(function (s) { ui.contrib[s.key] = shelterMax(s); });
      syncShelterSliders(); updateShelterToggles(); render();
    });
    $('sh-reset').addEventListener('click', function () {
      ui.contrib = {};
      syncShelterSliders(); updateShelterToggles(); render();
    });

    // Inputs
    el.income.addEventListener('input', setIncomeFromInput);
    el.income.addEventListener('focus', function () { el.income.select(); });

    el.quickpicks.addEventListener('click', function (e) {
      var b = e.target.closest('[data-income]'); if (!b) return;
      ui.gross = +b.dataset.income; syncControls(); render();
    });

    el.status.addEventListener('click', function (e) {
      var b = e.target.closest('[data-status]'); if (!b) return;
      ui.status = b.dataset.status; syncControls(); updateShelterToggles(); render();
    });
    // Arrow-key support for the radiogroup
    el.status.addEventListener('keydown', function (e) {
      if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].indexOf(e.key) === -1) return;
      e.preventDefault();
      var i = STATUSES.findIndex(function (s) { return s.key === ui.status; });
      var d = (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : -1;
      ui.status = STATUSES[(i + d + STATUSES.length) % STATUSES.length].key;
      syncControls(); updateShelterToggles(); render();
      el.status.querySelector('[aria-checked="true"]').focus();
    });

    el.state.addEventListener('change', function () { ui.state = el.state.value; render(); });

    // Numeric $-field wiring shared by the itemize and retirement inputs.
    function wireMoneyInput(input, get, set) {
      input.addEventListener('input', function () {
        var raw = input.value.replace(/[^0-9]/g, '');
        var n = raw === '' ? 0 : parseInt(raw, 10);
        set(clamp(isFinite(n) ? n : 0, 0, F.maxIncome));
        var caret = input.selectionStart, before = input.value.length;
        input.value = get() ? get().toLocaleString('en-US') : '';
        var after = input.value.length;
        try { input.setSelectionRange(caret + (after - before), caret + (after - before)); } catch (e) {}
        render();
      });
      input.addEventListener('focus', function () { input.select(); });
    }
    [['prop', el.itmProp], ['mortgage', el.itmMortgage], ['charity', el.itmCharity], ['medical', el.itmMedical]]
      .forEach(function (pair) {
        var key = pair[0];
        wireMoneyInput(pair[1], function () { return ui.itm[key]; }, function (v) { ui.itm[key] = v; });
      });
    wireMoneyInput(el.retSs, function () { return ui.ret.ss; }, function (v) { ui.ret.ss = v; });
    wireMoneyInput(el.retOther, function () { return ui.ret.other; }, function (v) { ui.ret.other = v; });

    el.bonusAmounts.addEventListener('click', function (e) {
      var b = e.target.closest('[data-bonus]'); if (!b) return;
      ui.bonus = +b.dataset.bonus; syncControls(); render();
    });

    el.raiseAmts.addEventListener('click', function (e) {
      var b = e.target.closest('[data-raise]'); if (!b) return;
      ui.raise = +b.dataset.raise; syncControls();
      render();
    });

    Array.prototype.forEach.call(document.querySelectorAll('[data-share]'), function (b) {
      b.addEventListener('click', share);
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-print]'), function (b) {
      b.addEventListener('click', function () { window.print(); });
    });

    // Sticky mini bar appears once the calculator result scrolls out of view
    var calc = document.querySelector('.calc__result');
    if ('IntersectionObserver' in window && calc) {
      new IntersectionObserver(function (entries) {
        var vis = entries[0].isIntersecting;
        el.ministrip.setAttribute('data-show', vis ? '0' : '1');
        el.ministrip.setAttribute('aria-hidden', vis ? 'true' : 'false');
      }, { rootMargin: '-120px 0px 0px 0px' }).observe(calc);
    }

    // Date stamps
    var stamped = F.dataAsOf;
    ['stamp-date', 'foot-updated'].forEach(function (id) { if ($(id)) $(id).textContent = stamped; });
    if ($('foot-year')) $('foot-year').textContent = F.taxYear;
    if ($('foot-copy')) $('foot-copy').textContent = F.taxYear;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else { init(); }
})();
