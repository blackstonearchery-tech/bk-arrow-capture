/* BK Arrow Capture — Pure Ground-Truth Benchmark & Alias Extraction Module
 * Ports catalog matching & alias guardrails 1:1 from Blackstone Kinetics (importer.js + arrow-scanner.js).
 * Domain rule: a blank field in ground_truth.json means "not present in the photos" —
 * excluded from accuracy denominator and flagged as hallucinated if AI invents a concrete value.
 */
(function (root) {
  'use strict';

  const SPINE_RE = /\b(175|200|235|250|260|300|325|340|350|380|400|450|500|600|700)\b/;
  const GENERIC_ALIAS_BLOCKLIST = new Set([
    'press fit', 'press-fit', 'standard', 'field point', 'target point',
    'glue in point', 'glue-in point', 'bullet point', 'broadhead',
    'mechanical broadhead', 'fixed broadhead', 'insert', 'outsert',
    'half out', 'half-out', 'collar', 'collar visible', 'arrow wrap',
    '4 inch arrow wrap', 'lighted nock', 'standard nock', 'nock',
    'vane', 'vanes', 'unknown'
  ]);

  const STOP_WORDS = new Set([
    'the', 'and', 'for', 'with', 'arrow', 'arrows', 'build', 'setup', 'bow',
    'shaft', 'shafts', 'point', 'points', 'broadhead', 'broadheads', 'bh',
    'insert', 'inserts', 'outsert', 'half', 'out', 'collar', 'wrap', 'wraps',
    'vane', 'vanes', 'fletch', 'nock', 'nocks', 'gr', 'grain', 'grains',
    'gpi', 'spine', 'in', 'inch', 'inches', 'std', 'standard', 'match', 'grade',
    'elite', 'series', 'solid', 'fixed', 'mechanical', 'steel', 'titanium', 'aluminum'
  ]);

  const BENCH_FIELDS = [
    'shaft',
    'spine',
    'vane',
    'vaneCount',
    'helical',
    'colors',
    'wrap',
    'nock',
    'insert',
    'collar',
    'point'
  ];

  const FIELD_LABELS = {
    shaft: 'Shaft',
    spine: 'Spine',
    vane: 'Vane',
    vaneCount: 'Vane Count',
    helical: 'Helical',
    colors: 'Colors',
    wrap: 'Wrap',
    nock: 'Nock',
    insert: 'Insert/Outsert',
    collar: 'Collar',
    point: 'Point/BH'
  };

  function isKnown(val) {
    if (val === null || val === undefined) return false;
    const s = String(val).trim().toLowerCase();
    return Boolean(s && s !== 'unknown' && s !== 'null' && s !== 'n/a' && s !== 'none');
  }

  function isBlank(val) {
    if (val === null || val === undefined) return true;
    return String(val).trim() === '';
  }

  function isNoneText(val) {
    if (!val) return false;
    return /^(none|no|n\/a|0|0\s*gr|none\s*\(0\s*gr\))$/i.test(String(val).trim());
  }

  function normalizeAliasKey(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/[^a-z0-9.]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100);
  }

  function isGenericOrAmbiguousAlias(category, rawQuery, targetName = '') {
    const key = normalizeAliasKey(rawQuery);
    if (key.length < 3) return true;
    if (GENERIC_ALIAS_BLOCKLIST.has(key)) return true;
    if (category === 'Wraps' && /^[a-z\s]+arrow wrap$/.test(key)) return true;
    if (category === 'Shafts' && !SPINE_RE.test(key) && SPINE_RE.test(String(targetName || ''))) {
      return true;
    }
    return false;
  }

  const UNDERSPECIFIED_VANE_FAMILIES = new Set(['aae airazr', 'aae hybrid', 'aae max']);

  function extractBrand(text) {
    const brands = ['victory', 'easton', 'gold tip', 'black eagle', 'day six', 'carbon express', 'aae', 'bohning', 'dca', 'tac', 'q2i', 'nap', 'nockturnal', 'lumenok'];
    const s = String(text || '').toLowerCase();
    for (const b of brands) {
      if (s.includes(b)) return b;
    }
    return '';
  }

  function isCrossBrandOrMisreadAlias(category, aiRawQuery, aiMatchedName, gtTargetName) {
    const aiKey = normalizeAliasKey(aiRawQuery);
    const gtLower = String(gtTargetName || '').trim().toLowerCase();
    const matchedLower = String(aiMatchedName || '').trim().toLowerCase();
    const aiBrand = extractBrand(aiRawQuery);
    const gtBrand = extractBrand(gtTargetName);

    // Block cross-brand aliases across Shafts, Vanes, Nocks
    if (['Shafts', 'Vanes', 'Nocks'].includes(category) && aiBrand && gtBrand && aiBrand !== gtBrand) {
      return true;
    }

    if (category === 'Vanes') {
      // Block underspecified family names (e.g. "aae airazr" -> "AAE Airazr 23" or "AAE Hybrid 26")
      if (UNDERSPECIFIED_VANE_FAMILIES.has(aiKey)) return true;
      // Block visual misreads where AI matched a DIFFERENT canonical vane in catalog
      if (matchedLower && gtLower && matchedLower !== gtLower) return true;
    }

    if (category === 'Shafts') {
      // Block shaft aliases where AI explicitly named a different canonical model/spine
      if (matchedLower && gtLower && matchedLower !== gtLower) return true;
    }

    return false;
  }

  function tokenize(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/\bair\s*rzr\b/g, 'airazr')
      .replace(/["""'']/g, ' ')
      .replace(/[^a-z0-9./-]+/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  }

  function matchCatalogComponent(pool, category, rawQuery, opts = {}) {
    const candidates = (pool || []).filter((c) => c && c.category === category && !isNoneText(c.name));
    if (!candidates.length || !rawQuery || !rawQuery.trim()) return null;

    let effQuery = (category === 'Nocks' && /\bgt\b/i.test(rawQuery) && !/gold\s*tip/i.test(rawQuery))
      ? `${rawQuery} Gold Tip`
      : rawQuery;
    if (category === 'Vanes') {
      effQuery = effQuery.replace(/\bair\s*rzr\b/gi, 'Airazr');
    }
    const qLower = effQuery.toLowerCase();
    const qTokens = tokenize(effQuery);
    const hintWeight = opts.hintWeight !== undefined && opts.hintWeight !== null ? Number(opts.hintWeight) : null;
    const hintSpine = opts.hintSpine ? String(opts.hintSpine) : null;

    let best = null;
    let bestScore = 0;

    candidates.forEach((cand) => {
      const nameLower = String(cand.name || '').toLowerCase();
      const brandLower = String(cand.brand || '').toLowerCase();
      const brandTokenSet = new Set(tokenize(brandLower));
      const cTokens = tokenize(`${cand.brand || ''} ${cand.name || ''} ${cand.spec || ''}`);
      let score = 0;

      // Hard reject wrong spine for Shafts
      const candSpineMatch = category === 'Shafts' ? String(cand.spec || cand.name || '').match(SPINE_RE) : null;
      const candSpine = candSpineMatch ? candSpineMatch[1] : null;
      if (category === 'Shafts' && hintSpine && candSpine) {
        if (candSpine !== hintSpine) return;
        score += 42;
      }

      if (nameLower && qLower.includes(nameLower)) score += 120;
      else if (nameLower && nameLower.includes(qLower.trim()) && qLower.trim().length >= 5) score += 75;

      if (brandLower && brandLower.length >= 2 && brandLower !== 'standard') {
        const brandRe = new RegExp(`\\b${brandLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
        if (brandRe.test(qLower)) score += 22;
      }

      let matchedTokens = 0;
      let nonBrandMatchedTokens = 0;
      const seenT = new Set();
      cTokens.forEach((ct) => {
        if (seenT.has(ct)) return;
        seenT.add(ct);
        const isBrandOrSpine = brandTokenSet.has(ct) || SPINE_RE.test(ct);
        if (qTokens.includes(ct)) {
          score += ct.length >= 4 ? 22 : 14;
          matchedTokens++;
          if (!isBrandOrSpine) nonBrandMatchedTokens++;
        } else if (ct.length >= 4 && qLower.includes(ct)) {
          score += 16;
          matchedTokens++;
          if (!isBrandOrSpine) nonBrandMatchedTokens++;
        }
      });

      // For Shafts, require at least one non-brand, non-spine model token match
      if (category === 'Shafts' && nonBrandMatchedTokens === 0 && (!nameLower || !qLower.includes(nameLower))) {
        return;
      }

      if (hintWeight !== null && !Number.isNaN(hintWeight) && hintWeight > 0) {
        const diff = Math.abs((Number(cand.weight) || 0) - hintWeight);
        if (diff < 0.6) score += 38;
        else if (diff <= 5) score += 12;
        else score -= 30;
      }

      if (category === 'Shafts' && matchedTokens === 0 && (!nameLower || !qLower.includes(nameLower))) score -= 40;
      if (category === 'Vanes' && matchedTokens === 0 && (!nameLower || !qLower.includes(nameLower))) score -= 40;
      if (category === 'Nocks' && matchedTokens === 0 && (!nameLower || !qLower.includes(nameLower))) score -= 35;

      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    });

    const minScore = opts.minScore !== undefined ? opts.minScore : 32;
    if (!best || bestScore < minScore) return null;
    return { component: best, score: bestScore };
  }

  function normalizeVaneColor(raw) {
    if (!isKnown(raw)) return '';
    const s = String(raw).trim().toLowerCase();
    const aliases = [
      [/flo.*orange|neon\s*orange|blaze\s*orange|bright\s*orange|\borange\b/, 'Flo Orange'],
      [/flo.*yellow|neon\s*yellow|chartreuse|bright\s*yellow|\byellow\b/, 'Flo Yellow'],
      [/hot\s*pink|flo.*pink|neon\s*pink|\bpink\b/, 'Hot Pink'],
      [/flo.*green|neon\s*green|lime|\bgreen\b/, 'Flo Green'],
      [/\bwhite\b/, 'White'],
      [/\bblack\b/, 'Black'],
      [/\bred\b/, 'Red'],
      [/\bblue\b/, 'Blue'],
      [/\bpurple\b|\bviolet\b/, 'Purple'],
      [/\bteal\b|\bturquoise\b|\baqua\b/, 'Teal'],
      [/\bgray\b|\bgrey\b|\bsilver\b/, 'Gray']
    ];
    for (const [re, target] of aliases) {
      if (re.test(s)) return target;
    }
    return String(raw).trim();
  }

  function normalizeHelical(raw) {
    if (!isKnown(raw)) return '';
    const s = String(raw).trim().toLowerCase();
    if (s.includes('right') || s === 'rh') return 'Right';
    if (s.includes('left') || s === 'lh') return 'Left';
    if (s.includes('straight')) return 'Straight';
    return '';
  }

  function extractSpine(raw) {
    const s = String(raw || '').trim();
    const m = s.match(SPINE_RE);
    if (m) return m[1];
    const num = s.match(/\b(\d{3})\b/);
    return num ? num[1] : '';
  }

  function splitColors(raw) {
    if (!raw) return [];
    const parts = Array.isArray(raw)
      ? raw
      : String(raw).split(/\s*(?:\/|,|&|\band\b)\s*/i);
    const out = parts.map((p) => normalizeVaneColor(p)).filter(Boolean);
    return Array.from(new Set(out));
  }

  function classifyInsertType(text) {
    const s = String(text || '').toLowerCase();
    if (!s || isNoneText(s)) return '';
    if ((s.includes('half') && s.includes('out')) || s.includes('outsert') || s.includes('shok')) return 'outsert';
    if (s.includes('hit') || s.includes('internal insert')) return 'hit';
    if (s.includes('insert')) return 'insert';
    return '';
  }

  function classifyPointType(text) {
    const s = String(text || '').toLowerCase();
    if (!s || isNoneText(s)) return '';
    if (s.includes('broadhead') || /\bbh\b/.test(s) || /iron\s*will|sevr|rage|grim\s*reaper|montec|magnus|slick\s*trick|schwacker/.test(s)) {
      if (s.includes('mech') || s.includes('expand') || /sevr|rage|grim\s*reaper|schwacker/.test(s)) return 'mechanical broadhead';
      if (s.includes('fixed') || /iron\s*will|montec|magnus|slick\s*trick/.test(s)) return 'fixed broadhead';
      return 'broadhead';
    }
    if (s.includes('field') || s.includes('bullet') || s.includes('target') || s.includes('glue') || /\bfp\b/.test(s) || s.includes('tip') || /\bpoint\b/.test(s)) {
      return 'field point';
    }
    return '';
  }

  function tokenOverlapRatio(gtStr, aiStr) {
    const gtToks = tokenize(gtStr);
    const aiToks = tokenize(aiStr);
    if (!gtToks.length || !aiToks.length) return 0;
    const aiSet = new Set(aiToks);
    let hits = 0;
    gtToks.forEach((t) => { if (aiSet.has(t)) hits++; });
    return hits / gtToks.length;
  }

  function brandMatches(gtStr, aiStr) {
    const brands = ['victory', 'easton', 'gold tip', 'black eagle', 'day six', 'carbon express', 'aae', 'bohning', 'dca', 'tac', 'q2i', 'nockturnal', 'lumenok', 'iron will', 'sevr', 'rage', 'g5', 'magnus'];
    const g = String(gtStr || '').toLowerCase();
    const a = String(aiStr || '').toLowerCase();
    for (const b of brands) {
      if (g.includes(b) && a.includes(b)) return true;
    }
    return false;
  }

  function joinBrandModel(brand, model, extra = '') {
    const b = isKnown(brand) ? String(brand).trim() : '';
    const m = isKnown(model) ? String(model).trim() : '';
    const e = isKnown(extra) ? String(extra).trim() : '';
    const parts = [];
    if (b && (!m || !m.toLowerCase().startsWith(b.toLowerCase() + ' ')) && b.toLowerCase() !== m.toLowerCase()) {
      parts.push(b);
    }
    if (m) parts.push(m);
    const joined = parts.join(' ');
    if (e && !joined.toLowerCase().includes(e.toLowerCase())) {
      return `${joined} ${e}`.trim();
    }
    return joined;
  }

  function evaluateSample(sample, aiResponse, catalogPool = []) {
    const gt = (sample && sample.groundTruth && sample.groundTruth.verified) ? sample.groundTruth.verified : {};
    const scan = (aiResponse && aiResponse.scan) ? aiResponse.scan : {};
    const sh = scan.shaft || {};
    const fl = scan.fletching || {};
    const nk = scan.nock || {};
    const fe = scan.front_end || {};
    const pool = Array.isArray(catalogPool) ? catalogPool : [];

    const aiShaftRaw = joinBrandModel(sh.brand, sh.model, sh.spine);
    const aiShaftBrandModel = joinBrandModel(sh.brand, sh.model);
    const aiSpine = extractSpine(isKnown(sh.spine) ? sh.spine : aiShaftRaw);
    const aiVaneRaw = joinBrandModel(fl.vane_brand, fl.vane_model);
    const aiVaneCount = (fl.vane_count !== null && fl.vane_count !== undefined && Number.isFinite(Number(fl.vane_count)))
      ? Math.round(Number(fl.vane_count))
      : null;
    const aiHelical = normalizeHelical(fl.configuration);
    const aiColors = splitColors(fl.colors);
    const aiWrapStr = fl.has_wrap === true
      ? (isKnown(fl.wrap_color) ? `Yes (${fl.wrap_color})` : 'Yes')
      : (fl.has_wrap === false ? 'None' : '');
    const aiNockRaw = [nk.lighted === true ? 'Lighted' : '', nk.color, nk.style].filter(isKnown).join(' ').trim();
    const aiNockQuery = [nk.lighted === true ? 'lighted nock' : '', isKnown(nk.style) ? nk.style : ''].filter(Boolean).join(' ').trim();
    const aiInsertRaw = isKnown(fe.component_type) ? String(fe.component_type).trim() : '';
    const aiCollarStr = fe.collar_visible === true ? 'Visible' : (fe.collar_visible === false ? 'None' : '');
    const aiPointRaw = [fe.point_type, isKnown(fe.point_brand_guess) ? fe.point_brand_guess : ''].filter(isKnown).join(' ').trim();

    const aiShaftMatch = aiShaftRaw ? matchCatalogComponent(pool, 'Shafts', aiShaftRaw, { hintSpine: aiSpine || null, minScore: 28 }) : null;
    const aiVaneMatch = aiVaneRaw ? matchCatalogComponent(pool, 'Vanes', aiVaneRaw, { minScore: 26 }) : null;
    const aiNockMatch = aiNockQuery ? matchCatalogComponent(pool, 'Nocks', aiNockQuery, { minScore: 22 }) : null;
    const aiWrapQuery = fl.has_wrap === true ? (isKnown(fl.wrap_color) ? `${fl.wrap_color} arrow wrap` : '4 inch arrow wrap') : '';
    const aiWrapMatch = aiWrapQuery ? matchCatalogComponent(pool, 'Wraps', aiWrapQuery, { minScore: 8 }) : null;

    const fields = {};
    const missingCatalogParts = [];
    const candidateAliases = [];

    const addCandidateAlias = (category, aiRawQuery, aiMatchedName, aiConfidence, gtTargetName) => {
      if (!aiRawQuery || !gtTargetName) return;
      const aiRawKey = normalizeAliasKey(aiRawQuery);
      if (isGenericOrAmbiguousAlias(category, aiRawKey, gtTargetName)) return;
      if (isCrossBrandOrMisreadAlias(category, aiRawQuery, aiMatchedName, gtTargetName)) return;
      candidateAliases.push({
        sample_id: sample.sampleId,
        source: 'gt_benchmark',
        category,
        ai_raw_query: String(aiRawQuery).trim().slice(0, 160),
        ai_raw_key: aiRawKey,
        ai_matched_name: String(aiMatchedName || '').trim().slice(0, 160),
        ai_confidence: Number(aiConfidence) || 0,
        user_selected_name: String(gtTargetName).trim().slice(0, 160),
        was_corrected: String(aiMatchedName || '').trim().toLowerCase() !== String(gtTargetName).trim().toLowerCase()
      });
    };

    const gtShaftText = String(gt.shaft || '').trim();
    const gtSpineText = String(gt.spine || '').trim();
    const gtSpine = extractSpine(gtSpineText || gtShaftText);

    // 1. Shaft
    if (isBlank(gtShaftText)) {
      fields.shaft = {
        status: 'not_present',
        gt: '',
        ai: aiShaftBrandModel || aiShaftRaw,
        hallucinated: Boolean(aiShaftBrandModel)
      };
    } else {
      const gtShaftQuery = [gtShaftText, gtSpine && !gtShaftText.includes(gtSpine) ? gtSpine : ''].filter(Boolean).join(' ');
      const gtShaftMatch = matchCatalogComponent(pool, 'Shafts', gtShaftQuery, { hintSpine: gtSpine || null, minScore: 28 });
      if (!gtShaftMatch && pool.length > 0) {
        missingCatalogParts.push({ category: 'Shafts', name: gtShaftQuery, sampleId: sample.sampleId });
      }
      const catalogSame = Boolean(gtShaftMatch && aiShaftMatch && gtShaftMatch.component.name.toLowerCase() === aiShaftMatch.component.name.toLowerCase());
      const overlap = tokenOverlapRatio(gtShaftText, aiShaftRaw);
      let status = 'fail';
      if (catalogSame || overlap >= 0.8) status = 'pass';
      else if (overlap >= 0.45 || brandMatches(gtShaftText, aiShaftRaw)) status = 'partial';
      fields.shaft = {
        status,
        gt: gtShaftText,
        ai: aiShaftRaw,
        aiCatalog: aiShaftMatch ? aiShaftMatch.component.name : '',
        gtCatalog: gtShaftMatch ? gtShaftMatch.component.name : '',
        hallucinated: false
      };
      if (gtShaftMatch && aiShaftRaw) {
        addCandidateAlias('Shafts', aiShaftRaw, aiShaftMatch ? aiShaftMatch.component.name : '', sh.confidence, gtShaftMatch.component.name);
      }
    }

    // 2. Spine
    if (isBlank(gtSpineText)) {
      fields.spine = {
        status: 'not_present',
        gt: '',
        ai: aiSpine,
        hallucinated: Boolean(aiSpine)
      };
    } else {
      fields.spine = {
        status: (gtSpine && aiSpine && gtSpine === aiSpine) ? 'pass' : 'fail',
        gt: gtSpineText,
        ai: aiSpine,
        hallucinated: false
      };
    }

    // 3. Vane
    const gtVaneText = String(gt.vane || '').trim();
    if (isBlank(gtVaneText)) {
      fields.vane = {
        status: 'not_present',
        gt: '',
        ai: aiVaneRaw,
        hallucinated: Boolean(aiVaneRaw)
      };
    } else {
      const gtVaneMatch = matchCatalogComponent(pool, 'Vanes', gtVaneText, { minScore: 26 });
      if (!gtVaneMatch && pool.length > 0) {
        missingCatalogParts.push({ category: 'Vanes', name: gtVaneText, sampleId: sample.sampleId });
      }
      const catalogSame = Boolean(gtVaneMatch && aiVaneMatch && gtVaneMatch.component.name.toLowerCase() === aiVaneMatch.component.name.toLowerCase());
      const overlap = tokenOverlapRatio(gtVaneText, aiVaneRaw);
      let status = 'fail';
      if (catalogSame || overlap >= 0.8) status = 'pass';
      else if (overlap >= 0.45 || brandMatches(gtVaneText, aiVaneRaw)) status = 'partial';
      fields.vane = {
        status,
        gt: gtVaneText,
        ai: aiVaneRaw,
        aiCatalog: aiVaneMatch ? aiVaneMatch.component.name : '',
        gtCatalog: gtVaneMatch ? gtVaneMatch.component.name : '',
        hallucinated: false
      };
      if (gtVaneMatch && aiVaneRaw) {
        addCandidateAlias('Vanes', aiVaneRaw, aiVaneMatch ? aiVaneMatch.component.name : '', fl.confidence, gtVaneMatch.component.name);
      }
    }

    // 4. Vane Count
    if (isBlank(gt.vaneCount)) {
      fields.vaneCount = {
        status: 'not_present',
        gt: '',
        ai: aiVaneCount !== null ? String(aiVaneCount) : '',
        hallucinated: aiVaneCount !== null
      };
    } else {
      const gtCount = Math.round(Number(gt.vaneCount));
      fields.vaneCount = {
        status: (aiVaneCount !== null && gtCount === aiVaneCount) ? 'pass' : 'fail',
        gt: String(gt.vaneCount).trim(),
        ai: aiVaneCount !== null ? String(aiVaneCount) : '',
        hallucinated: false
      };
    }

    // 5. Helical
    if (isBlank(gt.helical)) {
      fields.helical = {
        status: 'not_present',
        gt: '',
        ai: aiHelical,
        hallucinated: Boolean(aiHelical)
      };
    } else {
      const gtHel = normalizeHelical(gt.helical) || String(gt.helical).trim();
      fields.helical = {
        status: (aiHelical && gtHel.toLowerCase() === aiHelical.toLowerCase()) ? 'pass' : 'fail',
        gt: String(gt.helical).trim(),
        ai: aiHelical,
        hallucinated: false
      };
    }

    // 6. Colors
    if (isBlank(gt.colors)) {
      fields.colors = {
        status: 'not_present',
        gt: '',
        ai: aiColors.join(' / '),
        hallucinated: aiColors.length > 0
      };
    } else {
      const gtColors = splitColors(gt.colors);
      const gtSet = new Set(gtColors.map((c) => c.toLowerCase()));
      const aiSet = new Set(aiColors.map((c) => c.toLowerCase()));
      let hits = 0;
      gtSet.forEach((c) => { if (aiSet.has(c)) hits++; });
      let status = 'fail';
      if (gtSet.size > 0 && hits === gtSet.size && aiSet.size === gtSet.size) status = 'pass';
      else if (hits > 0) status = 'partial';
      fields.colors = {
        status,
        gt: String(gt.colors).trim(),
        ai: aiColors.join(' / '),
        hallucinated: false
      };
    }

    // 7. Wrap
    const gtWrapText = String(gt.wrap || '').trim();
    if (isBlank(gtWrapText)) {
      fields.wrap = {
        status: 'not_present',
        gt: '',
        ai: aiWrapStr,
        hallucinated: fl.has_wrap === true
      };
    } else {
      const gtIsNone = isNoneText(gtWrapText);
      if (gtIsNone) {
        fields.wrap = {
          status: fl.has_wrap === false ? 'pass' : 'fail',
          gt: gtWrapText,
          ai: aiWrapStr,
          hallucinated: false
        };
      } else {
        const gtWrapMatch = matchCatalogComponent(pool, 'Wraps', gtWrapText, { minScore: 18 });
        if (!gtWrapMatch && pool.length > 0) {
          missingCatalogParts.push({ category: 'Wraps', name: gtWrapText, sampleId: sample.sampleId });
        }
        const status = fl.has_wrap === true ? 'pass' : 'fail';
        fields.wrap = {
          status,
          gt: gtWrapText,
          ai: aiWrapStr,
          hallucinated: false
        };
        if (gtWrapMatch && aiWrapQuery) {
          addCandidateAlias('Wraps', aiWrapQuery, aiWrapMatch ? aiWrapMatch.component.name : '', fl.confidence, gtWrapMatch.component.name);
        }
      }
    }

    // 8. Nock
    const gtNockText = String(gt.nock || '').trim();
    if (isBlank(gtNockText)) {
      fields.nock = {
        status: 'not_present',
        gt: '',
        ai: aiNockRaw,
        hallucinated: Boolean(aiNockRaw)
      };
    } else {
      const gtNockMatch = matchCatalogComponent(pool, 'Nocks', gtNockText, { minScore: 22 });
      if (!gtNockMatch && pool.length > 0) {
        missingCatalogParts.push({ category: 'Nocks', name: gtNockText, sampleId: sample.sampleId });
      }
      const gtLower = gtNockText.toLowerCase();
      const gtWantsLighted = /lighted|nockturnal|lumenok/.test(gtLower);
      const lightedOk = !gtWantsLighted || nk.lighted === true;
      const catalogSame = Boolean(gtNockMatch && aiNockMatch && gtNockMatch.component.name.toLowerCase() === aiNockMatch.component.name.toLowerCase());
      const overlap = tokenOverlapRatio(gtNockText, aiNockRaw);
      let status = 'fail';
      if ((catalogSame || overlap >= 0.7) && lightedOk) status = 'pass';
      else if ((gtWantsLighted && nk.lighted === true) || overlap >= 0.35 || brandMatches(gtNockText, aiNockRaw)) status = 'partial';
      fields.nock = {
        status,
        gt: gtNockText,
        ai: aiNockRaw,
        aiCatalog: aiNockMatch ? aiNockMatch.component.name : '',
        gtCatalog: gtNockMatch ? gtNockMatch.component.name : '',
        hallucinated: false
      };
      if (gtNockMatch && aiNockQuery) {
        addCandidateAlias('Nocks', aiNockQuery, aiNockMatch ? aiNockMatch.component.name : '', nk.confidence, gtNockMatch.component.name);
      }
    }

    // 9. Insert / Outsert (visual type only — never penalize omitted hidden grain weight)
    const gtInsertText = String(gt.insert || '').trim();
    if (isBlank(gtInsertText)) {
      fields.insert = {
        status: 'not_present',
        gt: '',
        ai: aiInsertRaw,
        hallucinated: Boolean(aiInsertRaw)
      };
    } else {
      const gtType = classifyInsertType(gtInsertText);
      const aiType = classifyInsertType(aiInsertRaw);
      let status = 'fail';
      if (gtType && aiType) {
        if (gtType === aiType) status = 'pass';
        else if ((gtType === 'half-out' && aiType === 'outsert') || (gtType === 'outsert' && aiType === 'half-out') || (gtType === 'hit' && aiType === 'insert')) status = 'partial';
      } else if (tokenOverlapRatio(gtInsertText, aiInsertRaw) >= 0.5) {
        status = 'pass';
      }
      fields.insert = {
        status,
        gt: gtInsertText,
        ai: aiInsertRaw,
        hallucinated: false
      };
    }

    // 10. Collar (boolean visibility vs GT none/present)
    const gtCollarText = String(gt.collar || '').trim();
    if (isBlank(gtCollarText)) {
      fields.collar = {
        status: 'not_present',
        gt: '',
        ai: aiCollarStr,
        hallucinated: fe.collar_visible === true
      };
    } else {
      const gtIsNone = isNoneText(gtCollarText);
      const ok = gtIsNone ? fe.collar_visible === false : fe.collar_visible === true;
      fields.collar = {
        status: ok ? 'pass' : 'fail',
        gt: gtCollarText,
        ai: aiCollarStr,
        hallucinated: false
      };
    }

    // 11. Point / Broadhead (visual type only — never penalize omitted grain weight)
    const gtPointText = String(gt.point || '').trim();
    if (isBlank(gtPointText)) {
      fields.point = {
        status: 'not_present',
        gt: '',
        ai: aiPointRaw,
        hallucinated: Boolean(aiPointRaw)
      };
    } else {
      const gtPType = classifyPointType(gtPointText);
      const aiPType = classifyPointType(aiPointRaw);
      let status = 'fail';
      if (gtPType && aiPType) {
        if (gtPType === aiPType) status = 'pass';
        else if (gtPType.includes('broadhead') && aiPType.includes('broadhead')) status = 'partial';
      } else if (tokenOverlapRatio(gtPointText, aiPointRaw) >= 0.5) {
        status = 'pass';
      }
      fields.point = {
        status,
        gt: gtPointText,
        ai: aiPointRaw,
        hallucinated: false
      };
    }

    return {
      sampleId: sample.sampleId,
      model: (aiResponse && aiResponse.model) || '',
      warnings: Array.isArray(aiResponse && aiResponse.warnings) ? aiResponse.warnings : [],
      geometryCheck: fl.geometry_check || null,
      measuredVane: {
        lengthIn: fl.measured_length_in ?? null,
        heightIn: fl.measured_height_in ?? null
      },
      fields,
      missingCatalogParts,
      candidateAliases
    };
  }

  function summarizeBenchmark(sampleResults = []) {
    const perField = {};
    let totalPresent = 0;
    let totalPassed = 0;
    let totalPartial = 0;
    let totalFailed = 0;
    let totalNotPresent = 0;
    let totalHallucinated = 0;

    for (const f of BENCH_FIELDS) {
      perField[f] = {
        label: FIELD_LABELS[f] || f,
        present: 0,
        passed: 0,
        partial: 0,
        failed: 0,
        accuracyPct: null,
        notPresent: 0,
        hallucinated: 0
      };
    }

    const missingMap = new Map();
    for (const r of (Array.isArray(sampleResults) ? sampleResults : [])) {
      if (!r || !r.fields) continue;
      for (const f of BENCH_FIELDS) {
        const res = r.fields[f];
        if (!res) continue;
        const stat = perField[f];
        if (res.status === 'not_present') {
          stat.notPresent++;
          totalNotPresent++;
          if (res.hallucinated) {
            stat.hallucinated++;
            totalHallucinated++;
          }
        } else {
          stat.present++;
          totalPresent++;
          if (res.status === 'pass') {
            stat.passed++;
            totalPassed++;
          } else if (res.status === 'partial') {
            stat.partial++;
            totalPartial++;
          } else {
            stat.failed++;
            totalFailed++;
          }
        }
      }
      if (Array.isArray(r.missingCatalogParts)) {
        for (const mp of r.missingCatalogParts) {
          if (!mp || !mp.category || !mp.name) continue;
          const key = `${mp.category}|${mp.name.toLowerCase()}`;
          if (!missingMap.has(key)) {
            missingMap.set(key, { category: mp.category, name: mp.name, sampleIds: [mp.sampleId] });
          } else {
            const existing = missingMap.get(key);
            if (!existing.sampleIds.includes(mp.sampleId)) existing.sampleIds.push(mp.sampleId);
          }
        }
      }
    }

    for (const f of BENCH_FIELDS) {
      const stat = perField[f];
      stat.accuracyPct = stat.present > 0 ? Math.round((stat.passed / stat.present) * 100) : null;
    }

    const overallAccuracyPct = totalPresent > 0 ? Math.round((totalPassed / totalPresent) * 100) : null;

    return {
      sampleCount: Array.isArray(sampleResults) ? sampleResults.length : 0,
      overallAccuracyPct,
      totalPresent,
      totalPassed,
      totalPartial,
      totalFailed,
      totalNotPresent,
      totalHallucinated,
      perField,
      missingCatalogParts: Array.from(missingMap.values())
    };
  }

  function filterNewCorrectionRows(candidateRows = [], existingRows = []) {
    const existingKeys = new Set();
    for (const row of (Array.isArray(existingRows) ? existingRows : [])) {
      if (!row) continue;
      existingKeys.add(`${row.sample_id || ''}|${row.category || ''}|${row.ai_raw_key || ''}|${row.user_selected_name || ''}`);
    }
    const seen = new Set();
    const fresh = [];
    for (const row of (Array.isArray(candidateRows) ? candidateRows : [])) {
      if (!row || !row.ai_raw_key || !row.user_selected_name) continue;
      const key = `${row.sample_id || ''}|${row.category || ''}|${row.ai_raw_key}|${row.user_selected_name}`;
      if (existingKeys.has(key) || seen.has(key)) continue;
      seen.add(key);
      fresh.push(row);
    }
    return fresh;
  }

  const api = {
    BENCH_FIELDS,
    FIELD_LABELS,
    SPINE_RE,
    GENERIC_ALIAS_BLOCKLIST,
    isKnown,
    isBlank,
    normalizeAliasKey,
    isGenericOrAmbiguousAlias,
    isCrossBrandOrMisreadAlias,
    tokenize,
    matchCatalogComponent,
    normalizeVaneColor,
    normalizeHelical,
    joinBrandModel,
    evaluateSample,
    summarizeBenchmark,
    filterNewCorrectionRows
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.BKBenchmark = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
