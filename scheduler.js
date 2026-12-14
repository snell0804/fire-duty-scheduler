/**
 * 火調三劍客＿打火鑑識人員排班引擎 (scheduler.js)
 * 同時支援瀏覽器 (window.FireScheduler) 與 Node.js 單元測試 (module.exports)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.FireScheduler = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ROC_OFFSET = 1911;
  const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

  const DEFAULT_RULES = {
    workHours: 22,
    compHours: 12,
    annualHours: 8,
    officialHours: 8,
    rotationHours: 0,
    targetWorkDays: 15,
    maxConsecWork: 2,
    minConsecOff: 2,
    minDailyStaff: 1
  };

  const DEFAULT_EMPLOYEES = [
    { id: 'EMP1', name: '陳韋志', title: '隊員11', maxOvertime: 68, pin: '1111', role: '組員', short: '韋' },
    { id: 'EMP2', name: '陳慶沛', title: '隊員12', maxOvertime: 85, pin: '2222', role: '組員', short: '沛' },
    { id: 'EMP3', name: '沈治宇', title: '隊員13', maxOvertime: 71, pin: '3333', role: '組員', short: '宇' },
    { id: 'ADMIN', name: '排班管理者', title: '管理者', maxOvertime: 0, pin: '9999', role: '管理者', short: '管' }
  ];

  // 台灣 115年12月 ~ 116年12月 預設政府公告行政上班時數與重要國定假日註記
  const ADMIN_HOURS_PRESETS = {
    '11512': 176,
    '11601': 160,
    '11602': 120,
    '11603': 184,
    '11604': 160,
    '11605': 168,
    '11606': 168,
    '11607': 176,
    '11608': 176,
    '11609': 168,
    '11610': 160,
    '11611': 176,
    '11612': 184
  };

  const HOLIDAY_NOTES = {
    '11601': { 1: '元旦' },
    '11602': { 5: '除夕', 6: '春節', 7: '初二', 8: '初三', 28: '和平紀念日' },
    '11604': { 4: '兒童節', 5: '清明節' },
    '11606': { 9: '端午節' },
    '11609': { 15: '中秋節' },
    '11610': { 10: '國慶日' }
  };

  function parseYm(ym) {
    const rocYear = Number(String(ym).slice(0, 3));
    const month = Number(String(ym).slice(3, 5));
    const year = rocYear + ROC_OFFSET;
    const daysInMonth = new Date(year, month, 0).getDate();
    return { ym: String(ym), rocYear, year, month, daysInMonth };
  }

  function formatYmLabel(ym) {
    const { rocYear, month, year } = parseYm(ym);
    return `${rocYear}年${String(month).padStart(2, '0')}月（${year}）`;
  }

  function calcDefaultAdminHours(ym) {
    if (ADMIN_HOURS_PRESETS[ym]) return ADMIN_HOURS_PRESETS[ym];
    const { year, month, daysInMonth } = parseYm(ym);
    let weekdays = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const dow = new Date(year, month - 1, d).getDay();
      if (dow !== 0 && dow !== 6) weekdays++;
    }
    return weekdays * 8;
  }

  function buildMonthSkeleton(ym, initialRows) {
    const { year, month, daysInMonth } = parseYm(ym);
    const holidays = HOLIDAY_NOTES[ym] || {};
    const phases = [0, 2, 1];
    const days = [];
    for (let i = 0; i < daysInMonth; i++) {
      const d = i + 1;
      const dow = new Date(year, month - 1, d).getDay();
      const preset = initialRows && initialRows[i];
      const shifts = preset
        ? [...preset.shifts]
        : phases.map((p) => {
            const m = (i + p) % 4;
            return m === 0 || m === 1 ? '○' : '';
          });
      days.push({
        day: d,
        weekday: WEEKDAYS[dow],
        isWeekend: dow === 0 || dow === 6,
        shifts,
        reqOff: preset ? [...preset.reqOff] : ['', '', ''],
        reqOn: preset ? [...preset.reqOn] : ['', '', ''],
        note: preset ? preset.note : (holidays[d] || '')
      });
    }
    return {
      ym,
      year,
      month,
      daysInMonth,
      adminHours: calcDefaultAdminHours(ym),
      employees: DEFAULT_EMPLOYEES.filter((e) => e.role !== '管理者').map((e) => ({ ...e })),
      rules: { ...DEFAULT_RULES },
      days
    };
  }

  // 初始 11601 預載資料（對應 Google 試算表初始分頁）
  function buildInitial11601() {
    const raw = [
      ['○', '', '補', '', '', '補', '元旦'],
      ['○', '', '○', '', '', '', ''],
      ['', '○', '○', '', '', '', ''],
      ['○', '○', '', '', '', '', ''],
      ['○', '○', '', '', '', '', ''],
      ['○', '', '○', '', '', '', ''],
      ['', '○', '○', '', '', '', ''],
      ['', '○', '○', '', '', '', ''],
      ['○', '○', '', '', '', '', ''],
      ['○', '', '○', '', '', '', ''],
      ['', '○', '○', '', '', '', ''],
      ['補', '○', '', '補', '', '', ''],
      ['○', '補', '', '', '補', '', ''],
      ['○', '', '○', '', '', '', ''],
      ['', '○', '○', '', '', '', ''],
      ['○', '○', '', '', '', '', ''],
      ['○', '', '○', '', '', '', ''],
      ['○', '', '○', '', '', '', ''],
      ['', '○', '○', '', '', '', ''],
      ['補', '○', '', '補', '', '', ''],
      ['○', '補', '', '', '補', '', ''],
      ['○', '', '○', '', '', '', ''],
      ['', '○', '○', '', '', '', ''],
      ['', '○', '補', '', '', '補', ''],
      ['○', '休', '', '', '休', '', ''],
      ['○', '', '○', '', '', '', ''],
      ['', '○', '○', '', '', '', ''],
      ['休', '○', '', '休', '', '', ''],
      ['○', '', '補', '', '', '補', ''],
      ['○', '', '○', '', '', '', ''],
      ['', '○', '○', '', '', '', '']
    ];
    return buildMonthSkeleton(
      '11601',
      raw.map((r) => ({
        shifts: [r[0], r[1], r[2]],
        reqOff: [r[3], r[4], r[5]],
        reqOn: ['', '', ''],
        note: r[6]
      }))
    );
  }

  function calcEmployeeHours(matrix, empIndex, maxOvertime, adminHours, rules, overrideDay, overrideSym) {
    const r = { ...DEFAULT_RULES, ...(rules || {}) };
    let work = 0, rot = 0, comp = 0, annual = 0, official = 0;
    for (let d = 0; d < matrix.length; d++) {
      const val = d === overrideDay ? overrideSym : (matrix[d][empIndex] || '').trim();
      if (!val) work++;
      else if (val.startsWith('補')) comp++;
      else if (val.startsWith('休')) annual++;
      else if (val.startsWith('公')) official++;
      else rot++;
    }
    const workH = work * r.workHours;
    const compH = comp * r.compHours;
    const annualH = annual * r.annualHours;
    const officialH = official * r.officialHours;
    const totalHours = workH + compH + annualH + officialH;
    const excessHours = totalHours - adminHours;
    const afterOvertime = excessHours - maxOvertime;
    const remainingAfter12 = afterOvertime - 12;

    return {
      work, rot, comp, annual, official,
      workH, compH, annualH, officialH,
      totalHours, adminHours, excessHours,
      maxOvertime, afterOvertime, remainingAfter12
    };
  }

  function validateSchedule(monthData) {
    const { days, employees, adminHours, rules } = monthData;
    const N = days.length;
    const matrix = days.map((d) => d.shifts);
    const errors = [];
    const warnings = [];
    const dayStaffCounts = [];

    for (let d = 0; d < N; d++) {
      const cnt = days[d].shifts.filter((s) => !(s || '').trim()).length;
      dayStaffCounts.push(cnt);
      if (cnt < 1) {
        errors.push({ day: d + 1, type: 'NO_STAFF', message: `第 ${d + 1} 日無人上班（違反每日至少 1 人上班）` });
      }
    }

    const stats = [];
    for (let e = 0; e < 3; e++) {
      let cw = 0, co = 0;
      let cwHasForced = false;
      for (let d = 0; d < N; d++) {
        const works = !(days[d].shifts[e] || '').trim();
        const isReqOn = !!(days[d].reqOn[e] || '').trim();
        const isReqOff = !!(days[d].reqOff[e] || '').trim();

        if (isReqOn && !works) {
          warnings.push({ day: d + 1, empIndex: e, type: 'UNMET_ON', message: `${employees[e].name} 第 ${d + 1} 日填寫需要上班，目前未排班` });
        }
        if (isReqOff && works) {
          warnings.push({ day: d + 1, empIndex: e, type: 'UNMET_OFF', message: `${employees[e].name} 第 ${d + 1} 日填寫不可上班，目前仍排上班` });
        }

        if (works) {
          if (co === 1 && d > 1) {
            const forced = isReqOn || !!(days[d - 1].reqOff[e] || '').trim();
            if (!forced) {
              warnings.push({ day: d, empIndex: e, type: 'SHORT_OFF', message: `${employees[e].name} 第 ${d} 日僅單日休假（未滿連續 2 天）` });
            }
          }
          co = 0;
          cw++;
          if (isReqOn) cwHasForced = true;
          if (cw > 2 && !cwHasForced) {
            warnings.push({ day: d + 1, empIndex: e, type: 'OVER_WORK', message: `${employees[e].name} 至第 ${d + 1} 日已連續上班 ${cw} 天（超過 2 天上限）` });
          }
        } else {
          cw = 0;
          cwHasForced = false;
          co++;
        }
      }

      const st = calcEmployeeHours(matrix, e, employees[e].maxOvertime, adminHours, rules, -1, '');
      if (st.remainingAfter12 < -12) {
        warnings.push({ empIndex: e, type: 'LOW_HOURS', message: `${employees[e].name} 剩餘時數(已扣12)為 ${st.remainingAfter12}h，低於 -12 下限` });
      }
      stats.push({ ...st, employee: employees[e] });
    }

    return {
      ok: errors.length === 0,
      errors,
      warnings,
      dayStaffCounts,
      stats
    };
  }

  function createRng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffleArray(arr, rng) {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  /**
   * 兩階段動態規劃自動排假求解器
   * 支援模式：
   *  - mode: 'round-robin'（輪流填空：固定順位 2休2上，依組員順位輪流由月初往月底填空排假）
   *  - mode: 'random'（亂數填空：在 100% 遵守硬規則下隨機相位＋隨機微擾＋隨機抽籤填空，每次試算皆有不同組合）
   */
  function autoSchedule(monthData, options) {
    const opts = {
      mode: 'round-robin', // 'round-robin' | 'random'
      startEmpIndex: 0,    // 輪流起始人員：0=陳韋志, 1=陳慶沛, 2=沈治宇, -1=依月份自動輪替
      includeBasicLeaves: true,
      basicAnnual: 1,
      basicComp: 1,
      basicExtraOff: 1,
      seed: null,
      ...(options || {})
    };
    const isRandom = opts.mode === 'random';
    const seedVal = opts.seed !== null && opts.seed !== undefined
      ? Number(opts.seed)
      : ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0);
    const rng = createRng(seedVal);

    const { days, employees, adminHours, rules } = monthData;
    const N = days.length;
    const targetWork = (rules && rules.targetWorkDays) || 15;

    // 1. 衝突預檢
    const conflicts = [];
    const mustOff = [];
    const mustOn = [];
    const reqLeaveSym = [];

    for (let d = 0; d < N; d++) {
      mustOff.push([false, false, false]);
      mustOn.push([false, false, false]);
      reqLeaveSym.push(['', '', '']);
      let offCount = 0;
      for (let e = 0; e < 3; e++) {
        const offVal = (days[d].reqOff[e] || '').trim();
        const onVal = (days[d].reqOn[e] || '').trim();
        if (offVal && onVal) {
          conflicts.push(`第 ${d + 1} 日（週${days[d].weekday}）：${employees[e].name} 同時填寫「不可上班」與「需要上班」`);
        }
        if (offVal) {
          mustOff[d][e] = true;
          reqLeaveSym[d][e] = ['休', '補', '公', '○'].includes(offVal) ? offVal : '○';
          offCount++;
        }
        if (onVal) {
          mustOn[d][e] = true;
        }
      }
      if (offCount === 3) {
        conflicts.push(`第 ${d + 1} 日（週${days[d].weekday}）：3 位組員全數填寫不可上班，違反「每日至少 1 人上班」規定，請協調至少 1 人取消該日排休。`);
      }
    }

    if (conflicts.length > 0) {
      return { ok: false, conflicts, error: conflicts.join('\n') };
    }

    // 決定輪流順位（供輪流填空模式使用）
    const startIdx = opts.startEmpIndex === -1
      ? ((monthData.month || 1) - 1) % 3
      : Math.max(0, Math.min(2, Number(opts.startEmpIndex) || 0));
    const rotOrder = [startIdx, (startIdx + 1) % 3, (startIdx + 2) % 3];

    // 2. 64 狀態 DP 求解基準 2休2上（輪流模式優先對應起始順位；亂數模式隨機相位＋微擾抽樣）
    const allPhaseSets = [
      [0, 2, 1], [0, 1, 2], [2, 0, 1], [2, 1, 0], [1, 0, 2], [1, 2, 0],
      [0, 2, 3], [0, 3, 2], [3, 0, 1], [1, 3, 0], [2, 3, 1], [3, 2, 0]
    ];

    // 為輪流模式建構「起始人員先上班(phase 2)、第二順位(phase 1)、第三順位先休(phase 0)」的優先相位
    const preferredRRPhase = [0, 0, 0];
    preferredRRPhase[rotOrder[0]] = 2;
    preferredRRPhase[rotOrder[1]] = 1;
    preferredRRPhase[rotOrder[2]] = 0;

    const phaseSets = isRandom
      ? shuffleArray(allPhaseSets, rng)
      : [preferredRRPhase, ...allPhaseSets.filter((p) => p.join(',') !== preferredRRPhase.join(','))];

    const candidates = [];

    for (let pIdx = 0; pIdx < phaseSets.length; pIdx++) {
      const phases = phaseSets[pIdx];
      const dp = Array.from({ length: N + 1 }, () => new Float64Array(64).fill(1e15));
      const prevState = Array.from({ length: N + 1 }, () => new Int16Array(64).fill(-1));
      const prevMask = Array.from({ length: N + 1 }, () => new Int8Array(64).fill(-1));

      dp[0][63] = 0; // (O2, O2, O2)

      for (let d = 0; d < N; d++) {
        // 亂數模式下為每個合法 mask 加上極小隨機擾動（遠小於違規懲罰 40000），創造合法多樣變化
        const maskNoise = isRandom
          ? Array.from({ length: 8 }, () => rng() * 3.5)
          : null;

        for (let st = 0; st < 64; st++) {
          const curCost = dp[d][st];
          if (curCost >= 1e14) continue;
          const sArr = [st & 3, (st >> 2) & 3, (st >> 4) & 3];

          for (let mask = 1; mask <= 7; mask++) {
            let valid = true;
            let stepCost = maskNoise ? maskNoise[mask] : 0;
            const nextS = [0, 0, 0];

            for (let e = 0; e < 3; e++) {
              const works = ((mask >> e) & 1) === 1;
              if (works && mustOff[d][e]) { valid = false; break; }
              if (!works && mustOn[d][e]) { valid = false; break; }

              const prev = sArr[e];
              if (works) {
                if (prev === 1) {
                  stepCost += mustOn[d][e] ? 5 : 50000;
                  nextS[e] = 1;
                } else if (prev === 2) {
                  const userForced = mustOn[d][e] || (d > 0 && mustOff[d - 1][e]);
                  stepCost += userForced ? 20 : 40000;
                  nextS[e] = 0;
                } else {
                  nextS[e] = prev === 0 ? 1 : 0;
                }
              } else {
                nextS[e] = (prev === 2 || prev === 3) ? 3 : 2;
              }

              const prefWork = ((d + phases[e]) % 4) >= 2;
              if (works !== prefWork) stepCost += isRandom ? 1.8 : 3;
            }
            if (!valid) continue;

            const cnt = (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1);
            if (cnt === 3) stepCost += 6;

            const nst = nextS[0] | (nextS[1] << 2) | (nextS[2] << 4);
            const tot = curCost + stepCost;
            if (tot < dp[d + 1][nst]) {
              dp[d + 1][nst] = tot;
              prevState[d + 1][nst] = st;
              prevMask[d + 1][nst] = mask;
            }
          }
        }
      }

      let endSt = -1;
      let endCost = 1e18;
      for (let st = 0; st < 64; st++) {
        if (dp[N][st] >= 1e14) continue;
        let p = dp[N][st];
        for (let e = 0; e < 3; e++) {
          if (((st >> (e * 2)) & 3) === 2) p += 25;
        }
        if (p < endCost) {
          endCost = p;
          endSt = st;
        }
      }
      if (endSt === -1) continue;

      const masks = new Array(N);
      let cur = endSt;
      for (let d = N; d >= 1; d--) {
        masks[d - 1] = prevMask[d][cur];
        cur = prevState[d][cur];
      }

      const wDays = [0, 0, 0];
      for (let d = 0; d < N; d++) {
        for (let e = 0; e < 3; e++) {
          if ((masks[d] >> e) & 1) wDays[e]++;
        }
      }
      const spread = Math.max(...wDays) - Math.min(...wDays);
      const devTarget = wDays.reduce((acc, w) => acc + Math.pow(w - targetWork, 2), 0);
      // 輪流模式給予首選輪流相位額外偏好，但絕不蓋過硬規則違規懲罰
      const rrBonus = (!isRandom && pIdx === 0) ? -25 : 0;
      const totalScore = endCost + spread * 40 + devTarget * 15 + rrBonus;
      candidates.push({ masks, totalScore });
    }

    if (candidates.length === 0) {
      return { ok: false, conflicts: ['無法滿足所有條件組合，請放寬部分日期需求。'], error: '無法產生可行班表' };
    }

    candidates.sort((a, b) => a.totalScore - b.totalScore);
    let chosen;
    if (isRandom) {
      // 在零違規（與最優分差 <= 80）的候選解中隨機抽一組，保持高度多樣性且 100% 合規
      const minScore = candidates[0].totalScore;
      const pool = candidates.filter((c) => c.totalScore <= minScore + 80);
      chosen = pool[Math.floor(rng() * pool.length)];
    } else {
      chosen = candidates[0];
    }
    const bestMasks = chosen.masks;

    // 3. 建立班表矩陣
    const matrix = [];
    for (let d = 0; d < N; d++) {
      const row = ['', '', ''];
      for (let e = 0; e < 3; e++) {
        const works = ((bestMasks[d] >> e) & 1) === 1;
        row[e] = works ? '' : (mustOff[d][e] ? reqLeaveSym[d][e] : '○');
      }
      matrix.push(row);
    }

    // 4. 階段 2：依所選模式填入基本假別（預設 補×1、休×1、額外○×1）
    const placedExtra = [[], [], []];
    if (opts.includeBasicLeaves) {
      const quotas = [
        { sym: '補', count: Number(opts.basicComp) || 0 },
        { sym: '休', count: Number(opts.basicAnnual) || 0 },
        { sym: '○', count: Number(opts.basicExtraOff) || 0 }
      ];

      // 輔助函式：取得某員工某假別的所有合法候選日
      const getLegalCandidateDays = (e, sym) => {
        const list = [];
        for (let d = 0; d < N; d++) {
          if (matrix[d][e] !== '' || mustOn[d][e]) continue;
          const staffCnt = (matrix[d][0] === '' ? 1 : 0) + (matrix[d][1] === '' ? 1 : 0) + (matrix[d][2] === '' ? 1 : 0);
          if (staffCnt < 2) continue;

          const prevOff = d === 0 || matrix[d - 1][e] !== '';
          const nextOff = d === N - 1 || matrix[d + 1][e] !== '';
          if (!prevOff && !nextOff) continue;

          const sim = calcEmployeeHours(matrix, e, employees[e].maxOvertime, adminHours, rules, d, sym);
          if (sim.remainingAfter12 < -12) continue;

          let adjOffLen = 0;
          for (let k = d - 1; k >= 0 && matrix[k][e] !== ''; k--) adjOffLen++;
          for (let k = d + 1; k < N && matrix[k][e] !== ''; k++) adjOffLen++;

          list.push({ day: d, sim, adjOffLen, isWeekend: days[d].isWeekend });
        }
        return list;
      };

      // 建構每位員工待補配額任務
      const pendingByEmp = [[], [], []];
      for (const q of quotas) {
        if (q.count <= 0) continue;
        for (let e = 0; e < 3; e++) {
          let already = 0;
          if (q.sym !== '○') {
            for (let d = 0; d < N; d++) {
              if (matrix[d][e] === q.sym) already++;
            }
          }
          const need = Math.max(0, q.count - already);
          for (let k = 0; k < need; k++) {
            pendingByEmp[e].push(q.sym);
          }
        }
      }

      if (isRandom) {
        // 🎲 亂數填空：把所有人的待填任務洗牌，並從合法候選日中隨機抽籤填入
        const allTasks = [];
        for (let e = 0; e < 3; e++) {
          for (const sym of pendingByEmp[e]) allTasks.push({ e, sym });
        }
        const shuffledTasks = shuffleArray(allTasks, rng);

        for (const task of shuffledTasks) {
          const cands = getLegalCandidateDays(task.e, task.sym);
          if (!cands.length) continue;
          // 優先挑不造成超長連休的候選池，再完全隨機抽一天
          const minAdj = Math.min(...cands.map((c) => c.adjOffLen));
          const goodPool = cands.filter((c) => c.adjOffLen <= minAdj + 2);
          const picked = goodPool[Math.floor(rng() * goodPool.length)];
          matrix[picked.day][task.e] = task.sym;
          placedExtra[task.e].push(`${picked.day + 1}日(${task.sym})`);
        }
      } else {
        // 🔄 輪流填空：嚴格依 rotOrder（A → B → C → A → B → C）輪流推進日期游標填空
        const maxRounds = Math.max(...pendingByEmp.map((a) => a.length));
        let dayCursor = 0;
        const stepStride = Math.max(2, Math.floor(N / Math.max(3, maxRounds * 3)));

        for (let r = 0; r < maxRounds; r++) {
          for (const e of rotOrder) {
            const sym = pendingByEmp[e][r];
            if (!sym) continue;
            const cands = getLegalCandidateDays(e, sym);
            if (!cands.length) continue;

            // 挑選大於等於 dayCursor 的最近合法日（若已到月底則繞回月初），讓三人日期依序均勻錯開輪流
            let picked = cands.find((c) => c.day >= dayCursor);
            if (!picked) {
              // 繞回月初並優先選連休最短的格子
              cands.sort((a, b) => (a.adjOffLen - b.adjOffLen) || (a.day - b.day));
              picked = cands[0];
            }
            matrix[picked.day][e] = sym;
            placedExtra[e].push(`${picked.day + 1}日(${sym})`);
            dayCursor = (picked.day + stepStride) % N;
          }
        }
      }
    }

    // 5. 產出差異與驗證報告
    let diffCount = 0;
    const simMonth = {
      ...monthData,
      days: days.map((dayObj, i) => {
        for (let e = 0; e < 3; e++) {
          if ((dayObj.shifts[e] || '') !== matrix[i][e]) diffCount++;
        }
        return { ...dayObj, shifts: [...matrix[i]] };
      })
    };
    const validation = validateSchedule(simMonth);
    const modeLabel = isRandom
      ? '亂數填空'
      : `輪流填空（${employees[rotOrder[0]].name}→${employees[rotOrder[1]].name}→${employees[rotOrder[2]].name}）`;

    return {
      ok: true,
      mode: opts.mode,
      modeLabel,
      rotOrder,
      seed: seedVal,
      shiftsMatrix: matrix,
      diffCount,
      placedExtra,
      validation,
      previewMonth: simMonth
    };
  }

  function classifyShift(raw) {
    const val = (raw || '').trim();
    if (!val) return { kind: 'work', symbol: '上班', label: '上班', hoursText: '22h' };
    if (val.startsWith('補')) return { kind: 'comp', symbol: '補', label: '補休', hoursText: '+12h' };
    if (val.startsWith('休')) return { kind: 'annual', symbol: '休', label: '特休', hoursText: '+8h' };
    if (val.startsWith('公')) return { kind: 'official', symbol: '公', label: '公假', hoursText: '+8h' };
    return { kind: 'rot', symbol: '○', label: '輪休', hoursText: '0h' };
  }

  function formatDateBracket(dayItems) {
    if (!dayItems || !dayItems.length) return '[無]';
    return `[${dayItems.map((d) => d.mdLabel || `${d.day}日`).join('、')}]`;
  }

  /**
   * 產生當月份值班、休假行事曆與每人時數統計、上班日、補休日彙整資料
   */
  function buildMonthlyExportData(monthData) {
    const validation = validateSchedule(monthData);
    const { ym, year, month, daysInMonth, adminHours, employees, days } = monthData;

    const employeeSummaries = employees.map((emp, eIdx) => {
      const workDays = [];
      const compDays = [];
      const annualDays = [];
      const officialDays = [];
      const rotDays = [];

      days.forEach((d) => {
        const cls = classifyShift(d.shifts[eIdx]);
        const item = {
          day: d.day,
          weekday: d.weekday,
          isWeekend: d.isWeekend,
          note: d.note || '',
          mdLabel: `${month}/${d.day}`,
          shortLabel: `${month}/${d.day}(${d.weekday})`,
          dayLabel: `${d.day}日(${d.weekday})`
        };
        if (cls.kind === 'work') workDays.push(item);
        else if (cls.kind === 'comp') compDays.push(item);
        else if (cls.kind === 'annual') annualDays.push(item);
        else if (cls.kind === 'official') officialDays.push(item);
        else rotDays.push(item);
      });

      return {
        empIndex: eIdx,
        employee: emp,
        stats: validation.stats[eIdx],
        workDays,
        compDays,
        annualDays,
        officialDays,
        rotDays
      };
    });

    const firstDow = new Date(year, month - 1, 1).getDay();
    const cells = [];
    for (let k = 0; k < firstDow; k++) cells.push(null);

    days.forEach((d) => {
      const entries = employees.map((emp, eIdx) => {
        const raw = (d.shifts[eIdx] || '').trim();
        const cls = classifyShift(raw);
        return {
          empIndex: eIdx,
          name: emp.name,
          short: emp.short || emp.name.slice(-1),
          raw,
          kind: cls.kind,
          symbol: cls.symbol,
          label: cls.label,
          hoursText: cls.hoursText
        };
      });
      const staffCount = entries.filter((x) => x.kind === 'work').length;
      cells.push({
        day: d.day,
        weekday: d.weekday,
        isWeekend: d.isWeekend,
        note: d.note || '',
        staffCount,
        entries
      });
    });

    while (cells.length % 7 !== 0) cells.push(null);

    const calendarWeeks = [];
    for (let i = 0; i < cells.length; i += 7) {
      calendarWeeks.push(cells.slice(i, i + 7));
    }

    return {
      ym,
      ymLabel: formatYmLabel(ym),
      year,
      month,
      daysInMonth,
      adminHours,
      validation,
      employeeSummaries,
      calendarWeeks
    };
  }

  return {
    ROC_OFFSET,
    WEEKDAYS,
    DEFAULT_RULES,
    DEFAULT_EMPLOYEES,
    ADMIN_HOURS_PRESETS,
    parseYm,
    formatYmLabel,
    calcDefaultAdminHours,
    buildMonthSkeleton,
    buildInitial11601,
    calcEmployeeHours,
    validateSchedule,
    autoSchedule,
    classifyShift,
    formatDateBracket,
    buildMonthlyExportData
  };
});
