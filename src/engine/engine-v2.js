/*
 * FI planner engine v2 (+ v2.1 per-year forcedFlags/brokeFlags, math unchanged; v2.3 rule action "income"; v2.4 income spend flag). Pure functions, no DOM.
 *   FIEngine.parseTape(csvText) -> tape rows
 *   FIEngine.simulate(tape, settings, rules) -> { windows, bands, stats, rules }
 * tests/engine.test.mjs checks it against a separate, minimal simulator.
 * All dollar inputs are real (first-year) dollars unless a row says inflated: false.
 */
(function (root) {
  "use strict";

  function parseTape(text) {
    var lines = String(text).trim().split(/\r?\n/);
    var head = lines[0].split(",").map(function (s) { return s.trim(); });
    var ix = {
      year: head.indexOf("year"),
      stocks: head.indexOf("stocks_nominal"),
      bonds: head.indexOf("bonds_nominal"),
      cpiStart: head.indexOf("cpi_start"),
      cpiEnd: head.indexOf("cpi_end")
    };
    var out = [];
    for (var i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      var c = lines[i].split(",");
      out.push({
        year: parseInt(c[ix.year], 10),
        stocks: parseFloat(c[ix.stocks]),
        bonds: parseFloat(c[ix.bonds]),
        cpiStart: parseFloat(c[ix.cpiStart]),
        cpiEnd: parseFloat(c[ix.cpiEnd])
      });
    }
    out.sort(function (a, b) { return a.year - b.year; });
    return out;
  }

  // Tape columns can also arrive as a Grafana data frame (fields + values).
  function tapeFromFrame(frame) {
    var names = frame.schema.fields.map(function (f) { return f.name; });
    var vals = frame.data.values;
    function col(n) { return vals[names.indexOf(n)]; }
    var y = col("year");
    var out = [];
    for (var i = 0; i < y.length; i++) {
      out.push({
        year: +y[i],
        stocks: +col("stocks_nominal")[i],
        bonds: +col("bonds_nominal")[i],
        cpiStart: +col("cpi_start")[i],
        cpiEnd: +col("cpi_end")[i]
      });
    }
    out.sort(function (a, b) { return a.year - b.year; });
    return out;
  }

  function glideWeight(i0, f0, k, n, shape, enabled) {
    if (!enabled) return i0;
    var D = f0 - i0;
    if (shape !== "fast" || n <= 1) return i0 + (D * Math.min(k, n)) / n;
    var a = (D * (2 * n - 1)) / (n * n);
    var d = (2 * D) / (n * n);
    return i0 + k * a - (d * k * (k - 1)) / 2;
  }

  function scale3(list) {
    var s = list[0] + list[1] + list[2];
    if (s <= 0) return [1, 0, 0];
    return [list[0] / s, list[1] / s, list[2] / s];
  }

  function investedMix(alloc, k, n) {
    var s = glideWeight(alloc.start[0], alloc.end[0], k, n, alloc.glide, alloc.glideOn);
    var b = glideWeight(alloc.start[1], alloc.end[1], k, n, alloc.glide, alloc.glideOn);
    var sum = s + b;
    if (sum <= 0) return [1, 0];
    return [s / sum, b / sum];
  }

  function rowOn(row, t) {
    if (row.disabled) return false;
    if (t < row.start) return false;
    if (row.forever) return true;
    return t < row.start + row.years;
  }

  function rowCash(row, t, cum, m, series) {
    if (!rowOn(row, t)) return 0;
    if (!row.inflated) return row.amount;
    if (row.delay) {
      var idx = Math.min(Math.max(row.start, 0), series.length - 1);
      return row.amount * (m.cpiStart / series[idx].cpiStart);
    }
    return row.amount * cum;
  }

  // Strategy amount in real dollars. Returns { raw, value } where value has min/max applied.
  function strategyAmount(st, initial, years, portfolioReal, t, priorReturn, priorCum) {
    var yearsLeft = years - t;
    var raw, gainsPart = 0;
    if (st.name === "sensible") {
      var gain = priorCum > 0 ? priorReturn / priorCum : 0;
      gainsPart = (st.extrasRate / 100) * Math.max(0, gain);
      raw = initial * (st.baseRate / 100) + gainsPart;
    } else if (st.name === "constant") {
      raw = initial * (st.constantRate / 100);
    } else if (st.name === "percent") {
      raw = portfolioReal * (st.percentRate / 100);
    } else if (st.name === "oneOverN") {
      raw = yearsLeft > 0 ? portfolioReal / yearsLeft : portfolioReal;
    } else {
      var r = st.annuityRate / 100;
      if (yearsLeft <= 1) raw = portfolioReal;
      else if (Math.abs(r) < 1e-9) raw = portfolioReal / yearsLeft;
      else raw = (portfolioReal * r) / (1 - Math.pow(1 + r, -yearsLeft));
    }
    var value = raw;
    if (st.minOn) value = Math.max(value, st.min);
    if (st.maxOn) value = Math.min(value, st.max);
    // Gains share of the clamped value (min/max trim the gains part first).
    var gains = Math.max(0, Math.min(gainsPart, value - (raw - gainsPart)));
    return { raw: raw, value: value, gains: gains };
  }

  function test(c, ctx) {
    var v = ctx[c.metric];
    if (v == null || !isFinite(v)) return false;
    switch (c.op) {
      case ">": return v > c.value;
      case ">=": return v >= c.value;
      case "<": return v < c.value;
      case "<=": return v <= c.value;
      case "==": return v === c.value;
      default: return false;
    }
  }

  // Runs the rule list for one year. need is the core spend in real dollars.
  function applyRules(rules, ctx, need, hits) {
    var extras = [];
    var carves = [];
    var adj = []; // v2.2: per-rule change to need, reporting only
    var fired = [];
    var incomes = []; // v2.3: rule income, real dollars, offsets the draw like an income row
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (r.enabled === false) continue;
      var when = r.when || [];
      var ok = true;
      for (var j = 0; j < when.length; j++) if (!test(when[j], ctx)) { ok = false; break; }
      if (!ok) continue;
      var a = r.action || {};
      var before = need;
      var effect = 0;
      if (a.type === "add") need += a.amount;
      else if (a.type === "addPct") need += need * (a.pct / 100);
      else if (a.type === "set") need = a.amount;
      else if (a.type === "floor") need = Math.max(need, a.amount);
      else if (a.type === "cap") need = Math.min(need, a.amount);
      else if (a.type === "income") {
        var amt = Math.max(0, a.amount || 0);
        if (amt > 0) incomes.push({ amount: amt, rule: r.id });
        // v2.4: spend:true means the income pays for extra lifestyle that year (also an extra), so the net draw is unchanged.
        if (amt > 0 && a.spend) extras.push({ amount: amt, from: "invested", bucket: null, rule: r.id });
        effect = amt;
      } else if (a.type === "extra") {
        if (a.amount > 0) extras.push({ amount: a.amount, from: a.from || "invested", bucket: a.bucket || null, rule: r.id });
        effect = a.amount;
      } else if (a.type === "redirect") {
        var metric = ctx[a.metric || "strategyRawReal"];
        var surplus = (metric || 0) - (a.threshold || 0);
        if (surplus > 0) {
          var cap = a.cap == null ? Infinity : Math.max(0, a.cap);
          var toBucket = Math.min(cap, surplus);
          if (a.fund === "carve") {
            carves.push({ amount: toBucket, bucket: a.bucket || "bucket", rule: r.id });
          } else {
            extras.push({ amount: toBucket, from: a.from || "invested", bucket: a.bucket || "bucket", rule: r.id });
            if (a.remainder === "spend" && surplus > toBucket) {
              extras.push({ amount: surplus - toBucket, from: a.from || "invested", bucket: null, rule: r.id });
            }
          }
          effect = surplus;
        } else {
          continue;
        }
      }
      if (need < 0) need = 0;
      if (a.type !== "extra" && a.type !== "redirect" && a.type !== "income") { effect = need - before; if (effect) adj.push({ rule: r.id, amount: effect }); }
      var h = hits[r.id] || (hits[r.id] = { years: 0, total: 0 });
      h.years += 1;
      h.total += effect;
      fired.push(r.id);
    }
    return { need: need, extras: extras, carves: carves, adj: adj, fired: fired, incomes: incomes };
  }

  function addBucket(buckets, name, t, n, amount) {
    if (!buckets[name]) {
      buckets[name] = [];
      for (var k = 0; k < n; k++) buckets[name].push(0);
    }
    buckets[name][t] += amount;
  }

  function runWindow(settings, rules, series) {
    var n = settings.years;
    var st = settings.strategy;
    var al = settings.allocation;
    var fees = al.fees;
    var cashGrowth = (al.cashGrowth || 0) / 100;
    var rw = settings.runway || {};
    var runway = !!rw.on;
    var initial = settings.initial;
    var cpi0 = series[0].cpiStart;
    var incomes = settings.incomes || [];
    var withdrawals = settings.withdrawals || [];
    var startAge = settings.startAge == null ? null : settings.startAge;

    var hold = Math.max(0, rw.hold || 0);
    var floor = Math.min(hold, Math.max(0, rw.floor || 0));
    var months = Math.max(0, rw.months || 0);

    var initialW = scale3(al.start);
    var finalW = scale3(al.end);
    var weights = initialW.slice();
    var portfolio = initial;

    var reserve = 0, stocks = 0, bonds = 0;
    var stockIndex = 1, stockPeak = 1;
    if (runway) {
      var cash = Math.max(0, rw.cash || 0);
      reserve = cash > 0 ? Math.min(Math.max(0, initial), cash) : Math.min(Math.max(0, initial), (months / 12) * hold);
      var mix0 = investedMix(al, 0, n);
      var inv0 = Math.max(0, initial - reserve);
      stocks = inv0 * mix0[0];
      bonds = inv0 * mix0[1];
    }

    var priorReturn = 0, priorCum = 1, lastReturnPct = null;
    var out = {
      real: [], nominal: [], spend: [], spendNominal: [], runway: runway ? [] : null,
      buckets: {}, hits: {}, broke: false, brokeYear: null, forcedDownYears: 0, firstForcedDown: null,
      forcedFlags: [], brokeFlags: [], // v2.1: per-year markers, additive only
      detail: [] // v2.2: per-year breakdown in real (start-of-year CPI) dollars, reporting only
    };

    function pullInvested(amount) {
      var left = Math.max(0, amount);
      var takeS = Math.min(Math.max(stocks, 0), left);
      stocks -= takeS; left -= takeS;
      var takeB = Math.min(Math.max(bonds, 0), left);
      bonds -= takeB; left -= takeB;
      return left;
    }
    function pullReserve(amount) {
      var take = Math.min(Math.max(reserve, 0), Math.max(0, amount));
      reserve -= take;
      return amount - take;
    }

    for (var t = 0; t < n; t++) {
      var m = series[t];
      var forcedNow = false, brokeBefore = out.broke;
      var cum = m.cpiStart / cpi0;
      var endCum = m.cpiEnd / cpi0;
      var extraW = 0, extraI = 0, i;
      var dW = {}, dI = {}, cv;
      for (i = 0; i < withdrawals.length; i++) { cv = rowCash(withdrawals[i], t, cum, m, series); extraW += cv; if (cv) dW[withdrawals[i].id || ('w' + i)] = cum > 0 ? cv / cum : cv; }
      for (i = 0; i < incomes.length; i++) { cv = rowCash(incomes[i], t, cum, m, series); extraI += cv; if (cv) dI[incomes[i].id || ('i' + i)] = cum > 0 ? cv / cum : cv; }

      var totalNow = runway ? stocks + bonds + reserve : portfolio;
      var portReal = cum > 0 ? totalNow / cum : totalNow;
      var strat = strategyAmount(st, initial, n, portReal, t, priorReturn, priorCum);
      var ctx = {
        yearIndex: t,
        age: startAge == null ? null : startAge + t,
        calendarOffset: t,
        portfolioReal: portReal,
        portfolioPct: initial > 0 ? (portReal / initial) * 100 : null,
        lastReturnPct: lastReturnPct,
        runwayMonths: runway && hold > 0 ? ((cum > 0 ? reserve / cum : reserve) / (hold / 12)) : null,
        strategyReal: strat.value,
        strategyRawReal: strat.raw
      };
      // Spending always follows the strategy; with runway on, hold only sizes the cash buffer (months x hold, real).
      var base = strat.value;
      var ruled = applyRules(rules, ctx, base, out.hits);
      // v2.3: rule income joins the income rows (nominal in extraI, real in detail.incomes keyed by rule id).
      ruled.incomes.forEach(function (ri) {
        extraI += ri.amount * cum;
        dI[ri.rule] = (dI[ri.rule] || 0) + ri.amount;
      });
      var dX = {};
      var need = ruled.need;
      var extrasReal = 0;
      var extraBucketReal = 0;
      var coreReal;

      if (!runway) {
        var extrasNom = 0;
        ruled.extras.forEach(function (e) { extrasNom += e.amount * cum; });
        var net = need * cum + extraW + extrasNom - extraI;
        var sleeves;
        if (portfolio <= 1e-6) {
          sleeves = net < 0 ? weights.map(function (w) { return -net * w; }) : [0, 0, 0];
        } else if (net >= portfolio) {
          sleeves = [0, 0, 0];
          out.broke = true;
          if (out.brokeYear === null) out.brokeYear = t + 1;
        } else {
          sleeves = [
            portfolio * weights[0] - net * weights[0],
            portfolio * weights[1] - net * weights[1],
            portfolio * weights[2] - net * weights[2]
          ];
        }
        var rets = [m.stocks, m.bonds, cashGrowth];
        var grown = [
          sleeves[0] * (1 + rets[0]) * (1 - fees[0]),
          sleeves[1] * (1 + rets[1]) * (1 - fees[1]),
          sleeves[2] * (1 + rets[2]) * (1 - fees[2])
        ];
        var after = sleeves[0] + sleeves[1] + sleeves[2];
        var grownTotal = grown[0] + grown[1] + grown[2];
        priorReturn = grownTotal - after;
        priorCum = cum;
        lastReturnPct = after > 0 ? (priorReturn / after) * 100 : null;
        var targets = scale3([0, 1, 2].map(function (k) {
          return glideWeight(initialW[k], finalW[k], t + 1, n, al.glide, al.glideOn);
        }));
        if (al.rebalance && ((t + 1) % Math.max(1, al.rebalanceEvery) === 0)) {
          weights = targets;
          portfolio = grownTotal;
        } else if (grownTotal > 0) {
          weights = [grown[0] / grownTotal, grown[1] / grownTotal, grown[2] / grownTotal];
          portfolio = grownTotal;
        } else {
          portfolio = 0;
        }
        ruled.extras.forEach(function (e) {
          extrasReal += e.amount;
          if (!e.bucket) dX[e.rule] = (dX[e.rule] || 0) + e.amount;
          if (e.bucket) {
            extraBucketReal += e.amount;
            addBucket(out.buckets, e.bucket, t, n, e.amount);
          }
        });
        coreReal = need + (cum > 0 ? extraW / cum : extraW);
        totalNow = portfolio;
      } else {
        var r0 = m.stocks, r1 = m.bonds;
        var upYear = r0 > 0;
        var projected = stockIndex * (1 + r0);
        var sellStocks = upYear && !(rw.refill === "peak" && projected < stockPeak - 1e-9);
        var floorEff = Math.min(floor, need);
        var holdNominal = need * cum + extraW;
        var floorNominal = floorEff * cum + extraW;
        var reportNominal = holdNominal;
        var unmet = 0;
        if (extraI >= holdNominal) {
          reserve += extraI - holdNominal;
        } else if (sellStocks) {
          unmet = pullInvested(holdNominal - extraI);
          if (unmet > 0.5) unmet = pullReserve(unmet);
          if (unmet > 1) {
            out.broke = true;
            if (out.brokeYear === null) out.brokeYear = t + 1;
          }
        } else {
          var needDown = holdNominal - extraI;
          if (reserve + 0.5 >= needDown) {
            reserve -= needDown;
          } else {
            reportNominal = floorNominal;
            var needFloor = Math.max(0, floorNominal - extraI);
            out.forcedDownYears += 1;
            forcedNow = true;
            if (out.firstForcedDown === null) out.firstForcedDown = t + 1;
            if (reserve + 0.5 >= needFloor) {
              reserve -= needFloor;
            } else {
              var cashPay = reserve;
              reserve = 0;
              unmet = pullInvested(Math.max(0, needFloor - cashPay));
              if (unmet > 1) {
                out.broke = true;
                if (out.brokeYear === null) out.brokeYear = t + 1;
              }
            }
          }
        }

        ruled.extras.forEach(function (e) {
          var nom = e.amount * cum;
          var short = e.from === "runway" ? pullReserve(nom) : pullInvested(nom);
          var funded = Math.max(0, nom - short);
          var fundedReal = cum > 0 ? funded / cum : funded;
          extrasReal += fundedReal;
          if (!e.bucket) dX[e.rule] = (dX[e.rule] || 0) + fundedReal;
          if (e.bucket) {
            extraBucketReal += fundedReal;
            addBucket(out.buckets, e.bucket, t, n, fundedReal);
          }
        });

        var investedBefore = stocks + bonds;
        var reserveRet = rw.earn === "bonds" ? r1 : cashGrowth;
        var reserveFee = rw.earn === "bonds" ? fees[1] : fees[2];
        stocks *= (1 + r0) * (1 - fees[0]);
        bonds *= (1 + r1) * (1 - fees[1]);
        reserve *= (1 + reserveRet) * (1 - reserveFee);
        stockIndex *= (1 + r0);
        if (stockIndex > stockPeak) stockPeak = stockIndex;
        priorReturn = (stocks + bonds) - investedBefore;
        priorCum = cum;
        lastReturnPct = investedBefore > 0 ? (priorReturn / investedBefore) * 100 : null;

        var target = (months / 12) * hold * (endCum > 0 ? endCum : cum);
        if (sellStocks && unmet <= 1 && reserve + 0.5 < target) {
          var gap = target - reserve;
          reserve += gap - pullInvested(gap);
        }
        // Cap the runway at months x hold (real): any cash above it (income surplus, interest, starting cash) goes to invested.
        if (reserve > target + 0.5) {
          var excess = reserve - target;
          var mixX = investedMix(al, t + 1, n);
          stocks += excess * mixX[0];
          bonds += excess * mixX[1];
          reserve = target;
        }
        if (al.rebalance && ((t + 1) % Math.max(1, al.rebalanceEvery) === 0)) {
          var mix = investedMix(al, t + 1, n);
          var pot = stocks + bonds;
          stocks = pot * mix[0];
          bonds = pot * mix[1];
        }
        totalNow = stocks + bonds + reserve;
        var actual = Math.max(0, reportNominal - unmet);
        coreReal = cum > 0 ? actual / cum : actual;
        out.runway.push(endCum > 0 ? reserve / endCum : reserve);
      }

      // Carved buckets come out of the core spend, never more than was actually spent.
      var carvedReal = 0, dC = {};
      ruled.carves.forEach(function (c) {
        var amt = Math.min(c.amount, Math.max(0, coreReal - carvedReal));
        carvedReal += amt;
        if (amt) dC[c.bucket] = (dC[c.bucket] || 0) + amt;
        addBucket(out.buckets, c.bucket, t, n, amt);
      });
      var personal = Math.max(0, coreReal - carvedReal + extrasReal - extraBucketReal);
      out.spend.push(personal);
      var wReal = 0; Object.keys(dW).forEach(function (k) { wReal += dW[k]; });
      out.detail.push({ base: base, adj: ruled.adj, fired: ruled.fired, gains: strat.gains, need: need, core: coreReal - wReal, withdrawals: dW, incomes: dI, extras: dX, carved: dC, toBuckets: extraBucketReal, ret: lastReturnPct });
      out.spendNominal.push(personal * cum);
      out.nominal.push(totalNow);
      out.real.push(endCum > 0 ? totalNow / endCum : totalNow);
      out.forcedFlags.push(forcedNow);
      out.brokeFlags.push(out.broke && (brokeBefore || out.brokeYear === t + 1));
    }

    out.bucketTotals = {};
    out.bucketYears = {};
    Object.keys(out.buckets).forEach(function (b) {
      var tot = 0, yrs = 0;
      out.buckets[b].forEach(function (v) { tot += v; if (v > 0.5) yrs += 1; });
      out.bucketTotals[b] = tot;
      out.bucketYears[b] = yrs;
    });
    return out;
  }

  function windowSeries(tape, startYear, n, loop) {
    var by = {};
    tape.forEach(function (m) { by[m.year] = m; });
    var first = tape[0].year;
    var last = tape[tape.length - 1].year;
    if (!loop && startYear + n - 1 > last) return null;
    var out = [];
    for (var t = 0; t < n; t++) {
      var y = startYear + t;
      var laps = 0;
      if (y > last) { laps = Math.floor((y - first) / (last - first + 1)); y = first + ((y - first) % (last - first + 1)); }
      if (!by[y]) return null;
      if (laps === 0) { out.push(by[y]); continue; }
      // v2.1 fix: chain CPI across the wrap so inflation keeps compounding instead of resetting to 1871 levels.
      var k = Math.pow(tape[tape.length - 1].cpiEnd / tape[0].cpiStart, laps);
      out.push({ year: by[y].year, stocks: by[y].stocks, bonds: by[y].bonds, cpiStart: by[y].cpiStart * k, cpiEnd: by[y].cpiEnd * k });
    }
    return out;
  }

  function percentile(sorted, p) {
    if (!sorted.length) return 0;
    var i = (sorted.length - 1) * p;
    var lo = Math.floor(i), hi = Math.ceil(i);
    if (lo === hi) return sorted[lo];
    return sorted[lo] * (hi - i) + sorted[hi] * (i - lo);
  }

  function distro(values) {
    var s = values.slice().sort(function (a, b) { return a - b; });
    var sum = 0;
    for (var i = 0; i < s.length; i++) sum += s[i];
    return {
      min: s.length ? s[0] : 0,
      p10: percentile(s, 0.1),
      p25: percentile(s, 0.25),
      p50: percentile(s, 0.5),
      p75: percentile(s, 0.75),
      p90: percentile(s, 0.9),
      max: s.length ? s[s.length - 1] : 0,
      mean: s.length ? sum / s.length : 0
    };
  }

  function simulate(tape, settings, rules) {
    rules = rules || [];
    var n = settings.years;
    var first = tape[0].year;
    var last = tape[tape.length - 1].year;
    var lo = settings.startYearMin == null ? first : Math.max(first, settings.startYearMin);
    var hi = settings.startYearMax == null ? last : Math.min(last, settings.startYearMax);
    var windows = [];
    for (var y = lo; y <= hi; y++) {
      var series = windowSeries(tape, y, n, settings.loop);
      if (!series) continue;
      var w = runWindow(settings, rules, series);
      w.start = y;
      w.spendStats = distro(w.spend);
      w.heldLine = !w.broke && w.forcedDownYears === 0;
      windows.push(w);
    }

    var bucketNames = {};
    windows.forEach(function (w) { Object.keys(w.buckets).forEach(function (b) { bucketNames[b] = true; }); });
    bucketNames = Object.keys(bucketNames);

    var bands = [];
    for (var t = 0; t < n; t++) {
      var row = {
        yearIndex: t,
        real: distro(windows.map(function (w) { return w.real[t]; })),
        nominal: distro(windows.map(function (w) { return w.nominal[t]; })),
        spend: distro(windows.map(function (w) { return w.spend[t]; })),
        spendNominal: distro(windows.map(function (w) { return w.spendNominal[t]; })),
        runway: settings.runway && settings.runway.on
          ? distro(windows.map(function (w) { return w.runway[t]; })) : null,
        buckets: {}
      };
      bucketNames.forEach(function (b) {
        row.buckets[b] = distro(windows.map(function (w) { return w.buckets[b] ? w.buckets[b][t] : 0; }));
      });
      bands.push(row);
    }

    var count = windows.length;
    var broke = windows.filter(function (w) { return w.broke; }).length;
    var forced = windows.filter(function (w) { return w.forcedDownYears > 0; }).length;
    var held = windows.filter(function (w) { return w.heldLine; }).length;
    var bucketStats = {};
    bucketNames.forEach(function (b) {
      bucketStats[b] = {
        windowsAny: windows.filter(function (w) { return (w.bucketYears[b] || 0) > 0; }).length,
        lifetime: distro(windows.map(function (w) { return w.bucketTotals[b] || 0; }))
      };
    });
    var ruleStats = rules.map(function (r) {
      var fired = windows.filter(function (w) { return w.hits[r.id] && w.hits[r.id].years > 0; });
      return {
        id: r.id,
        label: r.label,
        windowsFired: fired.length,
        years: distro(windows.map(function (w) { return w.hits[r.id] ? w.hits[r.id].years : 0; })),
        total: distro(windows.map(function (w) { return w.hits[r.id] ? w.hits[r.id].total : 0; }))
      };
    });

    return {
      windows: windows,
      bands: bands,
      stats: {
        count: count,
        neverBroke: count - broke,
        broke: broke,
        heldLine: held,
        forcedDownAny: forced,
        successNeverBrokePct: count ? (100 * (count - broke)) / count : 0,
        successHeldLinePct: count ? (100 * held) / count : 0,
        endReal: distro(windows.map(function (w) { return w.real[n - 1]; })),
        buckets: bucketStats
      },
      rules: ruleStats
    };
  }

  var api = {
    parseTape: parseTape,
    tapeFromFrame: tapeFromFrame,
    simulate: simulate,
    runWindow: runWindow,
    windowSeries: windowSeries,
    glideWeight: glideWeight,
    distro: distro
  };
  root.FIEngine = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
