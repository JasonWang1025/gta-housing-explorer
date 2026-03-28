/* global d3 */

const MAX_REGIONS = 5;

const state = {
  xFeature: "bedrooms",
  selectedRegions: new Set(),
  selectedPointId: null,
  top10Active: false,
  top10Threshold: null
};

const page = {
  scatter: {
    selector: "#scatterSvg",
    margin: { top: 26, right: 18, bottom: 44, left: 56 }
  },
  bar: {
    selector: "#barSvg"
  }
};

function moneyCAD(value) {
  // Dataset is already in CAD, keep formatting readable.
  const num = Number(value);
  if (!Number.isFinite(num)) return "N/A";
  return num.toLocaleString("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
}

function roomsCount(d) {
  const r = (Number(d.bedrooms) || 0) + (Number(d.bathrooms) || 0);
  return r > 0 ? r : 0;
}

function computeTop10Threshold(data) {
  const prices = data.map((d) => d.price).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!prices.length) return null;
  // "Top 10%" by price: threshold at the 90th percentile.
  return d3.quantile(prices, 0.9);
}

function updateRegionCount(el, selectedRegions) {
  const n = selectedRegions && selectedRegions.size ? selectedRegions.size : 0;
  el.textContent = `${n} / ${MAX_REGIONS} regions selected · beeswarm & box plot use this set`;
}

function topRegionsByListingCount(rows, n) {
  const counts = d3.rollup(rows, (v) => v.length, (d) => d.region);
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return sorted.slice(0, Math.min(n, sorted.length)).map((e) => e[0]);
}

function buildRegionCheckboxes(containerEl, regions, onToggle, isChecked = () => false) {
  containerEl.innerHTML = "";
  const frag = document.createDocumentFragment();

  regions.forEach((region) => {
    const wrap = document.createElement("div");
    wrap.className = "checkboxItem";

    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = region;
    input.checked = isChecked(region);

    const label = document.createElement("label");
    label.textContent = region;

    input.addEventListener("change", () => onToggle(region, input.checked));

    wrap.appendChild(input);
    wrap.appendChild(label);
    frag.appendChild(wrap);
  });

  containerEl.appendChild(frag);
}

function setCheckboxesFromState(regionContainerEl) {
  const inputs = regionContainerEl.querySelectorAll('input[type="checkbox"]');
  inputs.forEach((input) => {
    const region = input.value;
    input.checked = state.selectedRegions.has(region);
  });
}

function categoriesForAxis(rows, key) {
  const nums = rows.map((d) => Number(d[key])).filter((v) => Number.isFinite(v));
  if (!nums.length) return [0];
  const lo = Math.floor(d3.min(nums));
  const hi = Math.ceil(d3.max(nums));
  return d3.range(lo, hi + 1);
}

function categoryKey(d, key) {
  const v = Number(d[key]);
  return Number.isFinite(v) ? Math.round(v) : 0;
}

/** Tukey box plot stats on `pricem` (millions). */
function boxStatsFromValues(values) {
  const v = values.filter((x) => Number.isFinite(x)).slice().sort(d3.ascending);
  const n = v.length;
  if (n === 0) return { n: 0 };
  const q1 = d3.quantileSorted(v, 0.25);
  const median = d3.quantileSorted(v, 0.5);
  const q3 = d3.quantileSorted(v, 0.75);
  const iqr = q3 - q1;
  const lowFence = q1 - 1.5 * iqr;
  const highFence = q3 + 1.5 * iqr;
  const within = v.filter((x) => x >= lowFence && x <= highFence);
  const whiskerLow = within[0];
  const whiskerHigh = within[within.length - 1];
  const outliers = v.filter((x) => x < lowFence || x > highFence);
  return { n, q1, median, q3, whiskerLow, whiskerHigh, outliers };
}

const MATCHER_ROW_CAP = 400;

function setupListingMatcher(data, regionList) {
  const priceMinEl = document.getElementById("matchPriceMin");
  const priceMaxEl = document.getElementById("matchPriceMax");
  const bedMinEl = document.getElementById("matchBedMin");
  const bedMaxEl = document.getElementById("matchBedMax");
  const bathMinEl = document.getElementById("matchBathMin");
  const bathMaxEl = document.getElementById("matchBathMax");
  const matcherRegionsEl = document.getElementById("matcherRegions");
  const matcherBtn = document.getElementById("matcherBtn");
  const matcherCountEl = document.getElementById("matcherCount");
  const matcherTbody = document.querySelector("#matcherTable tbody");

  if (
    !priceMinEl ||
    !priceMaxEl ||
    !matcherRegionsEl ||
    !matcherBtn ||
    !matcherCountEl ||
    !matcherTbody
  ) {
    return () => {};
  }

  const pMinAll = d3.min(data, (d) => d.price);
  const pMaxAll = d3.max(data, (d) => d.price);
  priceMinEl.placeholder = Number.isFinite(pMinAll) ? String(Math.floor(pMinAll)) : "min CAD";
  priceMaxEl.placeholder = Number.isFinite(pMaxAll) ? String(Math.ceil(pMaxAll)) : "max CAD";

  buildRegionCheckboxes(matcherRegionsEl, regionList, () => {}, () => false);

  function parseNum(el, fallback) {
    const v = parseFloat(String(el.value).trim());
    return Number.isFinite(v) ? v : fallback;
  }

  function parseRoomBound(el, fallback) {
    const t = String(el.value).trim();
    if (!t) return fallback;
    const v = Number(t);
    return Number.isFinite(v) ? v : fallback;
  }

  function runMatcher() {
    const pLo = parseNum(priceMinEl, -Infinity);
    const pHi = parseNum(priceMaxEl, Infinity);
    const bdLo = parseRoomBound(bedMinEl, -Infinity);
    const bdHi = parseRoomBound(bedMaxEl, Infinity);
    const baLo = parseRoomBound(bathMinEl, -Infinity);
    const baHi = parseRoomBound(bathMaxEl, Infinity);

    const regionInputs = matcherRegionsEl.querySelectorAll('input[type="checkbox"]');
    const picked = new Set(
      [...regionInputs].filter((inp) => inp.checked).map((inp) => inp.value)
    );

    const rows = data.filter((d) => {
      if (d.price < pLo || d.price > pHi) return false;
      if (picked.size > 0 && !picked.has(d.region)) return false;
      const bd = Number(d.bedrooms);
      const ba = Number(d.bathrooms);
      if (!Number.isFinite(bd) || bd < bdLo || bd > bdHi) return false;
      if (!Number.isFinite(ba) || ba < baLo || ba > baHi) return false;
      return true;
    });

    matcherTbody.innerHTML = "";
    const show = rows.slice(0, MATCHER_ROW_CAP);
    for (const d of show) {
      const tr = document.createElement("tr");
      tr.innerHTML = [
        `<td>${escapeHtml(d.region)}</td>`,
        `<td class="matcherAddr">${escapeHtml(String(d.address ?? ""))}</td>`,
        `<td>${moneyCAD(d.price)}</td>`,
        `<td>${fmtNum(d.pricem)}</td>`,
        `<td>${d.bedrooms}</td>`,
        `<td>${d.bathrooms}</td>`
      ].join("");
      matcherTbody.appendChild(tr);
    }

    const extra = rows.length > MATCHER_ROW_CAP ? ` (showing first ${MATCHER_ROW_CAP})` : "";
    matcherCountEl.textContent = `${rows.length} listing(s) match.${extra}`;
  }

  function clearMatcherForm() {
    [priceMinEl, priceMaxEl, bedMinEl, bedMaxEl, bathMinEl, bathMaxEl].forEach((el) => {
      if (el) el.value = "";
    });
    matcherRegionsEl.querySelectorAll('input[type="checkbox"]').forEach((inp) => {
      inp.checked = false;
    });
    matcherTbody.innerHTML = "";
    matcherCountEl.textContent = "";
  }

  matcherBtn.addEventListener("click", runMatcher);
  return clearMatcherForm;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(2) : "—";
}

function createScatterAndBar(data) {
  const regionList = Array.from(new Set(data.map((d) => d.region))).sort();
  const top5 = topRegionsByListingCount(data, MAX_REGIONS);
  state.selectedRegions = new Set(top5);

  const regionCountEl = document.getElementById("regionCount");
  const statusTextEl = document.getElementById("statusText");
  const regionFiltersEl = document.getElementById("regionFilters");

  const statsByRegion = new Map();
  regionList.forEach((region) => {
    const vals = data.filter((d) => d.region === region).map((d) => d.pricem);
    statsByRegion.set(region, boxStatsFromValues(vals));
  });

  updateRegionCount(regionCountEl, state.selectedRegions);

  const color = d3
    .scaleOrdinal()
    .domain(regionList)
    .range(regionList.map((_, i) => d3.interpolateRainbow(i / Math.max(1, regionList.length - 1))));

  const tooltip = d3
    .select("#tooltip")
    .style("opacity", 0);

  function positionTooltip(event) {
    const rect = scatterWrap.getBoundingClientRect();
    const tooltipNode = tooltip.node();
    const w = tooltipNode ? tooltipNode.offsetWidth : 0;
    const h = tooltipNode ? tooltipNode.offsetHeight : 0;

    // Tooltip is inside `#scatterWrap` (which is position: relative), so use container-relative coords.
    let left = event.clientX - rect.left;
    let top = event.clientY - rect.top;

    // Clamp so it stays within the visible area of the chart.
    if (w) left = Math.max(0, Math.min(left, rect.width - w));
    if (h) top = Math.max(0, Math.min(top, rect.height - h));

    tooltip.style("left", `${left}px`).style("top", `${top}px`);
  }

  buildRegionCheckboxes(
    regionFiltersEl,
    regionList,
    (region, checked) => {
      if (checked) {
        if (state.selectedRegions.size >= MAX_REGIONS && !state.selectedRegions.has(region)) {
          setCheckboxesFromState(regionFiltersEl);
          updateRegionCount(regionCountEl, state.selectedRegions);
          if (statusTextEl) {
            statusTextEl.textContent = `Already ${MAX_REGIONS} regions selected. Uncheck one before adding another.`;
          }
          return;
        }
        state.selectedRegions.add(region);
      } else {
        state.selectedRegions.delete(region);
      }
      updateRegionCount(regionCountEl, state.selectedRegions);
      updateStatus(statusTextEl, state);
      updateViz();
    },
    (region) => state.selectedRegions.has(region)
  );

  const top10Btn = document.getElementById("top10Btn");
  top10Btn.addEventListener("click", () => {
    state.top10Active = !state.top10Active;
    if (state.top10Active && state.top10Threshold == null) {
      state.top10Threshold = computeTop10Threshold(data);
    }
    top10Btn.textContent = state.top10Active
      ? "Top 10% Highlight: On (click to turn off)"
      : "Highlight Top 10% Most Expensive";
    updateViz();
  });

  const clearMatcherForm = setupListingMatcher(data, regionList) || (() => {});

  const resetAllBtn = document.getElementById("resetAllBtn");
  if (resetAllBtn) {
    resetAllBtn.addEventListener("click", () => {
      state.selectedRegions.clear();
      state.selectedPointId = null;
      state.top10Active = false;
      top10Btn.textContent = "Highlight Top 10% Most Expensive";
      setCheckboxesFromState(regionFiltersEl);
      updateRegionCount(regionCountEl, state.selectedRegions);
      clearMatcherForm();
      updateStatus(statusTextEl, state);
      updateViz();
    });
  }

  // --- Beeswarm chart (categorical X, price Y, force layout for horizontal spread) ---
  const scatterSvg = d3.select(page.scatter.selector);
  const scatterWrap = document.getElementById("scatterWrap");
  const scatterWidth = Math.max(520, scatterWrap.clientWidth - 40);
  const scatterHeight = 520;

  scatterSvg.attr("viewBox", `0 0 ${scatterWidth} ${scatterHeight}`).attr("preserveAspectRatio", "xMidYMid meet");

  const scatterG = scatterSvg.append("g");
  const scatterInner = {
    width: scatterWidth - page.scatter.margin.left - page.scatter.margin.right,
    height: scatterHeight - page.scatter.margin.top - page.scatter.margin.bottom
  };
  scatterG.attr("transform", `translate(${page.scatter.margin.left},${page.scatter.margin.top})`);

  const xAxisG = scatterG.append("g").attr("class", "axis xAxis").attr("transform", `translate(0,${scatterInner.height})`);
  const yAxisG = scatterG.append("g").attr("class", "axis yAxis");

  const xLabel = scatterG
    .append("text")
    .attr("class", "xLabel")
    .attr("text-anchor", "middle")
    .attr("x", scatterInner.width / 2)
    .attr("y", scatterInner.height + 34)
    .style("font-size", "13px")
    .text("Bedrooms");

  const yLabel = scatterG
    .append("text")
    .attr("class", "yLabel")
    .attr("text-anchor", "middle")
    .attr("transform", `rotate(-90)`)
    .attr("x", -scatterInner.height / 2)
    .attr("y", -40)
    .style("font-size", "13px")
    .text("Price (Millions of CAD)");

  const xBand = d3.scaleBand().padding(0.18);

  const yScale = d3.scaleLinear().range([scatterInner.height, 0]);

  const validPricePerRoom = data.map((d) => d.price_per_room).filter((v) => Number.isFinite(v));
  const baseSizeDomain = validPricePerRoom.length ? d3.extent(validPricePerRoom) : [0, 1];
  const sizeScale = d3.scaleSqrt().domain(baseSizeDomain).range([2.2, 10.5]);

  let beeSim = null;

  function beeswarmPositions(visibleRows, featureKey) {
    const pos = new Map();
    if (!visibleRows.length) return pos;

    if (beeSim) {
      beeSim.stop();
      beeSim = null;
    }

    const bw = xBand.bandwidth();
    const bandCenter = (d) => {
      const k = categoryKey(d, featureKey);
      const x0 = xBand(k);
      if (x0 === undefined) return scatterInner.width / 2;
      return x0 + bw / 2;
    };

    const nodes = visibleRows.map((d) => ({
      datum: d,
      x: bandCenter(d),
      y: yScale(d.pricem),
      r: Math.max(1.2, sizeScale(d.price_per_room))
    }));

    beeSim = d3
      .forceSimulation(nodes)
      .force("x", d3.forceX((n) => bandCenter(n.datum)).strength(0.48))
      .force("y", d3.forceY((n) => yScale(n.datum.pricem)).strength(0.9))
      .force("collide", d3.forceCollide((n) => n.r + 0.5).iterations(3))
      .stop();

    const tickN = Math.min(320, Math.max(72, Math.ceil(nodes.length / 22)));
    for (let i = 0; i < tickN; i += 1) beeSim.tick();
    beeSim = null;

    for (const n of nodes) {
      const d = n.datum;
      const k = categoryKey(d, featureKey);
      const x0 = xBand(k);
      if (x0 === undefined) continue;
      const lo = x0 + n.r + 1;
      const hi = x0 + bw - n.r - 1;
      n.x = Math.max(lo, Math.min(hi, n.x));
      n.y = Math.max(n.r + 1, Math.min(scatterInner.height - n.r - 1, n.y));
      pos.set(d.id, { x: n.x, y: n.y });
    }
    return pos;
  }

  const pointsG = scatterG.append("g").attr("class", "points");

  const points = pointsG
    .selectAll("circle")
    .data(data, (d) => d.id)
    .join("circle")
    .attr("cx", scatterInner.width / 2)
    .attr("cy", scatterInner.height / 2)
    .attr("r", (d) => Math.max(0.1, sizeScale(d.price_per_room)))
    .attr("fill", (d) => color(d.region))
    .attr("fill-opacity", 0.88)
    .attr("stroke", "none")
    .attr("stroke-width", 0)
    .attr("pointer-events", "auto")
    .on("mouseenter", (event, d) => {
      const perRoom = d.price_per_room;
      tooltip
        .style("opacity", 1)
        .attr("aria-hidden", "false")
        .html(
          `<strong>${d.region}</strong><br/>` +
            `${d.address}<br/>` +
            `Price: ${moneyCAD(d.price)}<br/>` +
            `Bedrooms: ${d.bedrooms}<br/>` +
            `Bathrooms: ${d.bathrooms}<br/>` +
            `Price per room: ${Number.isFinite(perRoom) ? moneyCAD(perRoom) : "N/A"}`
        );
      positionTooltip(event);
    })
    .on("mousemove", (event) => {
      positionTooltip(event);
    })
    .on("mouseleave", () => {
      tooltip.style("opacity", 0).attr("aria-hidden", "true");
    })
    .on("click", (event, d) => {
      event.stopPropagation();
      state.selectedPointId = state.selectedPointId === d.id ? null : d.id;
      updateStatus(statusTextEl, state);
      updateViz();
    });

  scatterSvg.on("click", (event) => {
    // Clicking empty space clears selection (circle clicks stop propagation).
    const target = event.target;
    const clickedCircle = target && target.closest ? target.closest("circle") : null;
    if (!clickedCircle) {
      state.selectedPointId = null;
      updateStatus(statusTextEl, state);
      updateViz();
    }
  });

  // --- Horizontal box plot: price on X, region names on Y (left axis, horizontal text). X-axis fits whiskers so boxes are not crushed by extreme outliers. ---
  const barSvg = d3.select(page.bar.selector);
  const priceInnerWidth = 620;
  const rowBandPx = 48;
  const boxPad = { top: 16, right: 36, bottom: 52, leftMin: 108, leftMax: 300 };
  let plotOuterWidth = 900;
  let plotOuterHeight = 360;

  barSvg.style("max-width", "none");

  const barG = barSvg.append("g").attr("class", "boxPlotRoot");

  const yRegion = d3.scaleBand().padding(0.28);
  const xPrice = d3.scaleLinear();

  const barGridG = barG.append("g").attr("class", "grid boxGrid");
  const boxLayer = barG.append("g").attr("class", "boxLayer");
  const boxXAxisG = barG.append("g").attr("class", "axis boxXAxis");
  const boxRegionAxisG = barG.append("g").attr("class", "axis boxRegionAxis");

  const boxXLabel = barSvg
    .append("text")
    .attr("class", "boxXLabelSvg")
    .attr("text-anchor", "middle")
    .style("font-size", "12px")
    .attr("fill", "rgba(15, 23, 42, 0.72)")
    .text("Price (millions CAD)");

  const boxEmptyMsg = barG
    .append("text")
    .attr("class", "boxEmptyMsg")
    .attr("text-anchor", "middle")
    .attr("fill", "rgba(15, 23, 42, 0.48)")
    .style("font-size", "12px")
    .text("Select 1–5 regions on the left to compare price distributions here.");

  const maxOutlierDots = 50;

  function fmtPrice(v) {
    return Number.isFinite(v) ? v.toFixed(2) : "—";
  }

  let boxCells = boxLayer.selectAll("g.boxCell");
  let lastInnerW = priceInnerWidth;
  let lastInnerH = 200;
  let lastXDomainMax = 1;

  function paintBoxCells(xPlotMax) {
    const bh = () => yRegion.bandwidth() * 0.62;
    const capH = () => Math.min(10, yRegion.bandwidth() * 0.36);

    boxCells.each(function (d) {
      const g = d3.select(this);
      const s = d.stats;
      const cy = yRegion.bandwidth() / 2;
      const t = g.select("title");
      if (s.n === 0) {
        t.text(`${d.region}: no listings`);
        g.selectAll(".whiskerLine, .whiskerCapHigh, .whiskerCapLow, .boxRect, .medianLine").style("visibility", "hidden");
        g.select(".outliersG").selectAll("*").remove();
        return;
      }
      t.text(
        `${d.region}\nn=${s.n}  whiskers: ${fmtPrice(s.whiskerLow)} – ${fmtPrice(s.whiskerHigh)}\n` +
          `Q1 ${fmtPrice(s.q1)}  median ${fmtPrice(s.median)}  Q3 ${fmtPrice(s.q3)}\n` +
          `Axis ~0–${fmtPrice(xPlotMax)}M (from whiskers); rings on right edge = outliers beyond scale (hover for value).`
      );
      g.selectAll(".whiskerLine, .whiskerCapHigh, .whiskerCapLow, .boxRect, .medianLine").style("visibility", "visible");

      g.select(".whiskerLine")
        .attr("x1", xPrice(s.whiskerLow))
        .attr("x2", xPrice(s.whiskerHigh))
        .attr("y1", cy)
        .attr("y2", cy);

      const ch = capH();
      g.select(".whiskerCapHigh")
        .attr("x1", xPrice(s.whiskerHigh))
        .attr("x2", xPrice(s.whiskerHigh))
        .attr("y1", cy - ch)
        .attr("y2", cy + ch);

      g.select(".whiskerCapLow")
        .attr("x1", xPrice(s.whiskerLow))
        .attr("x2", xPrice(s.whiskerLow))
        .attr("y1", cy - ch)
        .attr("y2", cy + ch);

      const xq1 = xPrice(s.q1);
      const xq3 = xPrice(s.q3);
      const left = Math.min(xq1, xq3);
      const wBox = Math.max(2, Math.abs(xq3 - xq1));
      const bhh = bh();
      g.select(".boxRect")
        .attr("x", left)
        .attr("y", cy - bhh / 2)
        .attr("width", wBox)
        .attr("height", bhh)
        .attr("fill", color(d.region));

      g.select(".medianLine")
        .attr("x1", xPrice(s.median))
        .attr("x2", xPrice(s.median))
        .attr("y1", cy - bhh / 2)
        .attr("y2", cy + bhh / 2);

      let pts = s.outliers;
      if (pts.length > maxOutlierDots) {
        const step = Math.ceil(pts.length / maxOutlierDots);
        pts = pts.filter((_, i) => i % step === 0);
      }
      g.select(".outliersG")
        .selectAll("circle")
        .data(pts)
        .join("circle")
        .attr("cx", (v) => (v <= xPlotMax ? xPrice(v) : xPrice(xPlotMax)))
        .attr("cy", (_, i) => cy + ((i % 5) - 2) * 2.4)
        .attr("r", (v) => (v > xPlotMax ? 3 : 2.4))
        .attr("fill", (v) => (v > xPlotMax ? "rgba(15, 23, 42, 0.12)" : color(d.region)))
        .attr("fill-opacity", (v) => (v > xPlotMax ? 0.95 : 0.88))
        .attr("stroke", (v) => (v > xPlotMax ? "#c2410c" : "rgba(15, 23, 42, 0.4)"))
        .attr("stroke-width", (v) => (v > xPlotMax ? 1.2 : 0.5))
        .each(function (v) {
          const c = d3.select(this);
          let tit = c.select("title");
          if (tit.empty()) tit = c.append("title");
          tit.text(
            v > xPlotMax
              ? `Outlier ${fmtPrice(v)}M (beyond axis ~${fmtPrice(xPlotMax)}M)`
              : `Outlier ${fmtPrice(v)}M`
          );
        });
    });
  }

  function selectedRegionsOrdered() {
    return regionList.filter((r) => state.selectedRegions.has(r));
  }

  function updateBoxPlot() {
    const ordered = selectedRegionsOrdered();
    const n = ordered.length;

    const longest = n ? d3.max(ordered, (r) => r.length) : 0;
    const leftPad = Math.min(boxPad.leftMax, Math.max(boxPad.leftMin, 16 + longest * 6.1));

    lastInnerH = Math.max(120, n * rowBandPx);
    lastInnerW = priceInnerWidth;

    plotOuterWidth = leftPad + lastInnerW + boxPad.right;
    plotOuterHeight = boxPad.top + lastInnerH + boxPad.bottom;

    barSvg
      .attr("viewBox", `0 0 ${plotOuterWidth} ${plotOuterHeight}`)
      .style("width", "100%")
      .style("height", `${plotOuterHeight}px`)
      .style("min-width", `${plotOuterWidth}px`);

    barG.attr("transform", `translate(${leftPad},${boxPad.top})`);

    boxXLabel.attr("x", leftPad + lastInnerW / 2).attr("y", plotOuterHeight - 12);

    boxEmptyMsg
      .attr("x", lastInnerW / 2)
      .attr("y", lastInnerH / 2)
      .style("display", n === 0 ? "block" : "none");

    const showPlot = n > 0;
    barGridG.style("display", showPlot ? null : "none");
    boxLayer.style("display", showPlot ? null : "none");
    boxXAxisG.style("display", showPlot ? null : "none");
    boxRegionAxisG.style("display", showPlot ? null : "none");
    boxXLabel.style("display", showPlot ? null : "none");

    if (!showPlot) {
      boxLayer.selectAll("g.boxCell").remove();
      boxCells = boxLayer.selectAll("g.boxCell");
      return;
    }

    let whiskerTop = 0;
    ordered.forEach((r) => {
      const s = statsByRegion.get(r);
      if (s && s.n > 0) whiskerTop = Math.max(whiskerTop, s.whiskerHigh);
    });
    if (!Number.isFinite(whiskerTop) || whiskerTop <= 0) whiskerTop = 1;
    lastXDomainMax = whiskerTop * 1.08;

    xPrice
      .domain([0, lastXDomainMax])
      .nice()
      .range([0, lastInnerW]);
    const xMaxShown = xPrice.domain()[1];

    yRegion.domain(ordered).range([0, lastInnerH]);

    boxXAxisG.attr("transform", `translate(0,${lastInnerH})`).call(d3.axisBottom(xPrice).ticks(6).tickFormat(d3.format(".2f")));

    boxRegionAxisG.call(
      d3
        .axisLeft(yRegion)
        .tickSize(0)
        .tickPadding(10)
    );
    boxRegionAxisG.select(".domain").remove();
    boxRegionAxisG.selectAll("text").style("font-size", "11px").style("fill", "rgba(15, 23, 42, 0.88)");

    barGridG
      .selectAll("line")
      .data(xPrice.ticks(6))
      .join("line")
      .attr("x1", (v) => xPrice(v))
      .attr("x2", (v) => xPrice(v))
      .attr("y1", 0)
      .attr("y2", lastInnerH)
      .attr("stroke", "rgba(15, 23, 42, 0.08)");

    const rows = ordered.map((region) => ({ region, stats: statsByRegion.get(region) }));

    boxCells = boxLayer
      .selectAll("g.boxCell")
      .data(rows, (d) => d.region)
      .join((enter) => {
        const g = enter.append("g").attr("class", "boxCell");
        g.append("title");
        g.append("line")
          .attr("class", "whiskerLine")
          .attr("stroke", "rgba(15, 23, 42, 0.42)")
          .attr("stroke-width", 1);
        g.append("line")
          .attr("class", "whiskerCapHigh")
          .attr("stroke", "rgba(15, 23, 42, 0.42)")
          .attr("stroke-width", 1);
        g.append("line")
          .attr("class", "whiskerCapLow")
          .attr("stroke", "rgba(15, 23, 42, 0.42)")
          .attr("stroke-width", 1);
        g.append("rect")
          .attr("class", "boxRect")
          .attr("fill-opacity", 0.42)
          .attr("stroke", "rgba(15, 23, 42, 0.35)")
          .attr("stroke-width", 1);
        g.append("line")
          .attr("class", "medianLine")
          .attr("stroke", "rgba(15, 23, 42, 0.88)")
          .attr("stroke-width", 2);
        g.append("g").attr("class", "outliersG");
        return g;
      })
      .attr("transform", (d) => `translate(0,${yRegion(d.region)})`)
      .style("cursor", "pointer")
      .attr("opacity", 1)
      .on("click", (event, d) => {
        event.stopPropagation();
        state.selectedRegions.delete(d.region);
        setCheckboxesFromState(regionFiltersEl);
        updateRegionCount(regionCountEl, state.selectedRegions);
        updateStatus(statusTextEl, state);
        updateViz();
      });

    paintBoxCells(xMaxShown);
  }

  function updateStatus(statusTextEl, state) {
    const selectedRegionCount = state.selectedRegions.size;
    const top10Text = state.top10Active ? "Top 10% highlight ON" : "Top 10% highlight OFF";
    const pointText = state.selectedPointId == null ? "None selected" : "One point selected";
    statusTextEl.textContent = `${selectedRegionCount} region(s) active. ${pointText}. ${top10Text}.`;
  }

  function visibleByRegion(d) {
    return state.selectedRegions.has(d.region);
  }

  function updateViz() {
    const xFeature = state.xFeature;
    const catDomain = categoriesForAxis(data, xFeature);
    xBand.domain(catDomain).range([0, scatterInner.width]);

    const visibleRows = data.filter(visibleByRegion);
    const yMax = visibleRows.length ? d3.max(visibleRows, (d) => d.pricem) : d3.max(data, (d) => d.pricem);
    yScale.domain([0, ((yMax || 1) * 1.08)]);

    xLabel.text(xFeature === "bedrooms" ? "Bedrooms" : "Bathrooms");

    scatterG.selectAll(".grid").remove();

    const t = scatterG.transition().duration(650);
    t.select(".xAxis").call(d3.axisBottom(xBand));
    t.select(".yAxis").call(d3.axisLeft(yScale).ticks(5));

    const grid = scatterG.append("g").attr("class", "grid");
    grid
      .selectAll("line.h")
      .data(yScale.ticks(5))
      .join("line")
      .attr("class", "h")
      .attr("x1", 0)
      .attr("x2", scatterInner.width)
      .attr("y1", (v) => yScale(v))
      .attr("y2", (v) => yScale(v))
      .attr("stroke", "rgba(15, 23, 42, 0.08)");
    grid
      .selectAll("line.v")
      .data(catDomain)
      .join("line")
      .attr("class", "v")
      .attr("x1", (k) => xBand(k))
      .attr("x2", (k) => xBand(k))
      .attr("y1", 0)
      .attr("y2", scatterInner.height)
      .attr("stroke", "rgba(15, 23, 42, 0.06)");

    const pos = beeswarmPositions(visibleRows, xFeature);

    const cxFallback = (d) => {
      const k = categoryKey(d, xFeature);
      const x0 = xBand(k);
      const bw = xBand.bandwidth();
      return (x0 !== undefined ? x0 : scatterInner.width / 2 - bw / 2) + (bw || 0) / 2;
    };

    points
      .transition()
      .duration(650)
      .ease(d3.easeCubicOut)
      .attr("cx", (d) => (pos.has(d.id) ? pos.get(d.id).x : cxFallback(d)))
      .attr("cy", (d) => (pos.has(d.id) ? pos.get(d.id).y : yScale(d.pricem)))
      .attr("fill", (d) => {
        if (state.selectedPointId != null && d.id === state.selectedPointId) return getComputedStyle(document.documentElement).getPropertyValue("--accent") || "#ff4d00";
        return color(d.region);
      })
      .attr("stroke", (d) => {
        if (state.selectedPointId != null && d.id === state.selectedPointId) return "#ffffff";
        if (state.top10Active && state.top10Threshold != null && Number(d.price) >= state.top10Threshold) return "#111111";
        return "none";
      })
      .attr("stroke-width", (d) => {
        if (state.selectedPointId != null && d.id === state.selectedPointId) return 2.5;
        if (state.top10Active && state.top10Threshold != null && Number(d.price) >= state.top10Threshold) return 2;
        return 0;
      })
      .attr("r", (d) => {
        const baseR = Math.max(0.1, sizeScale(d.price_per_room));
        if (!visibleByRegion(d)) return 0.1;
        if (state.selectedPointId != null && d.id === state.selectedPointId) return baseR * 1.95;
        return baseR;
      })
      .attr("fill-opacity", (d) => {
        if (!visibleByRegion(d)) return 0;
        if (state.selectedPointId == null) return 0.88;
        return d.id === state.selectedPointId ? 0.98 : 0.12;
      })
      .attr("pointer-events", (d) => (visibleByRegion(d) ? "auto" : "none"));

    // Bring selected point to front for better emphasis.
    if (state.selectedPointId != null) {
      points.filter((d) => d.id === state.selectedPointId).raise();
    }

    updateBoxPlot();
  }

  // x-axis dropdown wiring
  const xFeatureSelect = document.getElementById("xFeatureSelect");
  xFeatureSelect.addEventListener("change", () => {
    state.xFeature = xFeatureSelect.value;
    updateStatus(statusTextEl, state);
    updateViz();
  });

  // Set initial status and initial viz.
  updateStatus(statusTextEl, state);
  updateViz();
}

async function main() {
  const statusTextEl = document.getElementById("statusText");
  const dataUrl = "data/gta_housing.csv";

  let raw;
  try {
    raw = await d3.csv(dataUrl, d3.autoType);
  } catch (err) {
    console.error("Failed to load data CSV:", err);
    if (statusTextEl) {
      statusTextEl.textContent =
        "Failed to load `data/gta_housing.csv`. If you opened this page via file://, run a local web server (e.g. `python3 -m http.server`) and reload.";
    }
    return;
  }

  // Normalize derived attribute and an id for stable keying.
  raw.forEach((d, i) => {
    d.id = i;
    d.price = Number(d.price);
    d.pricem = Number(d.pricem);
    d.bedrooms = Number(d.bedrooms);
    d.bathrooms = Number(d.bathrooms);
    d.rooms = roomsCount(d);
    d.price_per_room = d.rooms > 0 ? d.price / d.rooms : NaN;
  });

  createScatterAndBar(raw);
}

main();

