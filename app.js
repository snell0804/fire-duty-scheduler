/**
 * 火調三劍客＿打火鑑識人員排班系統 — 前端互動與試算表同步 (app.js)
 * 整合 IMG_1333 極簡摘要卡、IMG_1334 橫向雙層卡片看板與右側快速排班欄、IMG_1336 筆刷排班
 */
(function () {
  'use strict';

  const FS = window.FireScheduler;
  const STORAGE_KEY = 'fire_duty_scheduler_v1_state';
  const API_URL_KEY = 'fire_duty_scheduler_api_url';
  const USER_KEY = 'fire_duty_scheduler_user';
  const VIEW_MODE_KEY = 'fire_duty_scheduler_view_mode';
  const COMPACT_KEY = 'fire_duty_scheduler_compact';
  const SIDEBAR_KEY = 'fire_duty_scheduler_sidebar_collapsed';

  const AVAILABLE_MONTHS = [
    '11512', '11601', '11602', '11603', '11604', '11605',
    '11606', '11607', '11608', '11609', '11610', '11611', '11612'
  ];

  // ==================== 應用程式狀態 ====================
  let apiUrl = '';
  let currentUser = null;
  let currentYm = '11601';
  let activeTab = 'schedule';
  let historySubtab = 'edit';
  let selectedLoginEmpId = 'EMP1';

  // 班表檢視模式：桌機預設 'board-month'（全寬看更多天數），中型螢幕 'board-biweek'，手機預設 'vertical'
  function getInitialViewMode() {
    try {
      const saved = localStorage.getItem(VIEW_MODE_KEY);
      if (['board-week', 'board-biweek', 'board-month', 'vertical'].includes(saved)) return saved;
    } catch (e) {}
    if (window.innerWidth >= 1200) return 'board-month';
    if (window.innerWidth >= 900) return 'board-biweek';
    return 'vertical';
  }

  let scheduleViewMode = getInitialViewMode();
  let boardWeekOffset = 0; // 週看板: 0..4; 雙週看板: 0 (1~15日) | 1 (16~月底)
  let boardCompact = localStorage.getItem(COMPACT_KEY) === '1';
  let sidebarCollapsed = localStorage.getItem(SIDEBAR_KEY) === '1';
  let activeBrush = 'modal'; // 'modal' | '' | '○' | '補' | '休' | '公'
  let exportScope = 'all'; // 'all' | '0' | '1' | '2'

  let store = loadLocalStore();

  let reqEmpIndex = 0;
  let reqMode = 'off-休';
  let reqViewMode = 'board'; // 'board' | 'calendar' | 'table'
  let draftReqOff = [[], [], []];
  let draftReqOn = [[], [], []];

  let editingCell = null;
  let autoPreviewResult = null;

  function nowStr() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  function shortNowStr() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function loadLocalStore() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.months && parsed.months['11601']) return parsed;
      }
    } catch (e) {}

    return {
      months: {
        '11601': FS.buildInitial11601()
      },
      editLogs: [
        {
          id: 'LOG-001',
          time: '2026-12-10 09:00:00',
          ym: '11601',
          operator: '系統初始化',
          actionType: '建立班表',
          targetDate: '全月(1~31日)',
          affected: '全體(3人)',
          beforeVal: '-',
          afterVal: '116年01月初始班表',
          note: '依上傳之 11601_火調三劍客_休假.xlsx 建立線上排班資料'
        }
      ],
      requestLogs: [
        {
          id: 'REQ-001',
          time: '2026-12-10 09:00:00',
          ym: '11601',
          empName: '沈治宇',
          actionType: '新增需求',
          targetDate: '116/01/01',
          reqType: '不可上班（補）',
          note: '元旦返家',
          status: '已排入'
        },
        {
          id: 'REQ-002',
          time: '2026-12-10 09:05:00',
          ym: '11601',
          empName: '陳韋志',
          actionType: '新增需求',
          targetDate: '116/01/12, 116/01/20, 116/01/28',
          reqType: '不可上班（補×2、休×1）',
          note: '依初始班表匯入',
          status: '已排入'
        },
        {
          id: 'REQ-003',
          time: '2026-12-10 09:10:00',
          ym: '11601',
          empName: '陳慶沛',
          actionType: '新增需求',
          targetDate: '116/01/13, 116/01/21, 116/01/25',
          reqType: '不可上班（補×2、休×1）',
          note: '依初始班表匯入',
          status: '已排入'
        }
      ]
    };
  }

  function saveLocalStore() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (e) {}
  }

  function getMonthData(ym) {
    if (!store.months[ym]) {
      store.months[ym] = FS.buildMonthSkeleton(ym);
      saveLocalStore();
    }
    return store.months[ym];
  }

  function addLocalEditLog(ym, operator, actionType, targetDate, affected, beforeVal, afterVal, note) {
    store.editLogs.unshift({
      id: 'LOG-' + String(Date.now()).slice(-6),
      time: nowStr(),
      ym,
      operator,
      actionType,
      targetDate,
      affected,
      beforeVal,
      afterVal,
      note: note || ''
    });
    saveLocalStore();
  }

  function addLocalRequestLog(ym, empName, actionType, targetDate, reqType, note, status) {
    store.requestLogs.unshift({
      id: 'REQ-' + String(Date.now()).slice(-6),
      time: nowStr(),
      ym,
      empName,
      actionType,
      targetDate,
      reqType,
      note: note || '',
      status: status || '已提交'
    });
    saveLocalStore();
  }

  // ==================== API 通訊層 ====================
  async function apiCall(payload) {
    if (!apiUrl) throw new Error('尚未設定 Google Apps Script 網址');
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      redirect: 'follow',
      body: JSON.stringify(payload)
    });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch (e) {
      throw new Error('試算表回傳格式異常，請確認 Apps Script 部署權限為「所有人」。');
    }
    if (!json.ok) throw new Error(json.error || '試算表同步失敗');
    return json;
  }

  async function apiPing(urlToTest) {
    const sep = urlToTest.includes('?') ? '&' : '?';
    const res = await fetch(`${urlToTest}${sep}action=ping`, { redirect: 'follow' });
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || '無法連線至 Apps Script');
    return json;
  }

  async function syncMonthFromCloud(ym) {
    if (!apiUrl) return;
    try {
      showToast('正在與 Google 試算表同步...');
      const res = await apiCall({
        action: 'getMonth',
        ym,
        createIfMissing: true,
        operator: currentUser ? currentUser.name : '網頁系統'
      });
      if (res.data) {
        const { year, month } = res.data;
        res.data.days.forEach((d) => {
          const dow = new Date(year, month - 1, d.day).getDay();
          d.isWeekend = dow === 0 || dow === 6;
        });
        store.months[ym] = res.data;
        saveLocalStore();
      }
      const hist = await apiCall({ action: 'getHistory', ym: '' });
      if (hist.editLogs) store.editLogs = hist.editLogs;
      if (hist.requestLogs) store.requestLogs = hist.requestLogs;
      saveLocalStore();
      renderAll();
      showToast('✅ 已完成 Google 試算表同步');
    } catch (err) {
      showToast('⚠️ 雲端同步失敗：' + err.message);
    }
  }

  // ==================== UI 工具 ====================
  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
  }

  function openModal(id) { document.getElementById(id).classList.remove('hidden'); }
  function closeModal(id) { document.getElementById(id).classList.add('hidden'); }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function updateSyncIndicators() {
    const isLive = Boolean(apiUrl);
    const loginPill = document.getElementById('login-sync-pill');
    const loginText = document.getElementById('login-sync-text');
    const headerDot = document.getElementById('header-sync-dot');
    const headerLabel = document.getElementById('header-sync-label');
    const refreshBtn = document.getElementById('btn-refresh-cloud');

    if (isLive) {
      loginPill.classList.add('live');
      loginText.textContent = '已連線 Google 試算表即時雙向同步';
      headerDot.style.background = '#10B981';
      headerLabel.textContent = '已連動雲端';
      refreshBtn.classList.remove('hidden');
    } else {
      loginPill.classList.remove('live');
      loginText.textContent = '本機預載模式（點下方即可綁定 Google 試算表）';
      headerDot.style.background = '#94A3B8';
      headerLabel.textContent = '試算表連動';
      refreshBtn.classList.add('hidden');
    }
    document.getElementById('api-url-input').value = apiUrl;
  }

  // ==================== 登入流程 ====================
  function renderLoginMembers() {
    const grid = document.getElementById('member-grid');
    grid.innerHTML = '';
    FS.DEFAULT_EMPLOYEES.forEach((emp, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'member-btn' + (emp.id === selectedLoginEmpId ? ' selected' : '');
      btn.innerHTML = `
        <span class="avatar-circle avatar-${idx}">${emp.short || emp.name.slice(-1)}</span>
        <span>
          <span class="m-name">${emp.name}</span>
          <span class="m-meta">${emp.title}${emp.role !== '管理者' ? ` · 加班 ${emp.maxOvertime}h` : ' · 全權限'}</span>
        </span>
      `;
      btn.addEventListener('click', () => {
        selectedLoginEmpId = emp.id;
        renderLoginMembers();
        const pinInput = document.getElementById('pin-input');
        pinInput.value = '';
        pinInput.focus();
      });
      grid.appendChild(btn);
    });
  }

  async function handleLoginSubmit() {
    const pin = document.getElementById('pin-input').value.trim();
    const errEl = document.getElementById('login-error');
    errEl.classList.add('hidden');

    if (!pin) {
      errEl.textContent = '請輸入 4 位數 PIN 碼';
      errEl.classList.remove('hidden');
      return;
    }

    const btn = document.getElementById('btn-login');
    btn.disabled = true;
    btn.textContent = '驗證登入中...';

    try {
      if (apiUrl) {
        const res = await apiCall({ action: 'login', empId: selectedLoginEmpId, pin });
        currentUser = res.user;
      } else {
        const found = FS.DEFAULT_EMPLOYEES.find((e) => e.id === selectedLoginEmpId);
        if (!found || found.pin !== pin) {
          throw new Error('PIN 碼錯誤（預設：陳韋志1111、陳慶沛2222、沈治宇3333、管理者9999）');
        }
        currentUser = {
          id: found.id, name: found.name, title: found.title,
          role: found.role, maxOvertime: found.maxOvertime
        };
      }
      sessionStorage.setItem(USER_KEY, JSON.stringify(currentUser));
      enterApp();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = '登入排班系統';
    }
  }

  function enterApp() {
    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    document.getElementById('header-user-info').textContent = `已登入：${currentUser.name}（${currentUser.role}）`;

    const idx = ['EMP1', 'EMP2', 'EMP3'].indexOf(currentUser.id);
    reqEmpIndex = idx >= 0 ? idx : 0;

    populateMonthSelectors();
    syncViewModeButtons();
    syncBrushButtons();
    resetRequestDraft();
    renderAll();

    if (apiUrl) syncMonthFromCloud(currentYm);
  }

  function logout() {
    currentUser = null;
    sessionStorage.removeItem(USER_KEY);
    document.getElementById('app-shell').classList.add('hidden');
    document.getElementById('login-screen').classList.remove('hidden');
    document.getElementById('pin-input').value = '';
  }

  // ==================== 導覽、月份與工具列同步 ====================
  function populateMonthSelectors() {
    const sel = document.getElementById('month-select');
    const histSel = document.getElementById('history-month-filter');
    sel.innerHTML = '';
    histSel.innerHTML = '<option value="">全部月份</option>';

    AVAILABLE_MONTHS.forEach((ym) => {
      const label = FS.formatYmLabel(ym);
      const opt = document.createElement('option');
      opt.value = ym;
      opt.textContent = label;
      if (ym === currentYm) opt.selected = true;
      sel.appendChild(opt);

      const hOpt = document.createElement('option');
      hOpt.value = ym;
      hOpt.textContent = label;
      histSel.appendChild(hOpt);
    });
  }

  function switchTab(tabName) {
    activeTab = tabName;
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
    document.getElementById(`tab-${tabName}`).classList.remove('hidden');
    document.querySelectorAll('.desktop-nav-btn, .bottom-nav-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tabName);
    });

    if (tabName === 'requests') {
      resetRequestDraft();
      renderRequestsTab();
    } else if (tabName === 'hours') {
      renderHoursTab();
    } else if (tabName === 'history') {
      renderHistoryTab();
    } else {
      renderScheduleTab();
    }
  }

  function syncLayoutControls() {
    const ws = document.getElementById('schedule-workspace');
    if (ws) ws.classList.toggle('sidebar-collapsed', sidebarCollapsed);

    const sideBtn = document.getElementById('btn-toggle-sidebar');
    if (sideBtn) {
      sideBtn.classList.toggle('is-active', sidebarCollapsed);
      sideBtn.textContent = sidebarCollapsed ? '◫ 展開側欄' : '◫ 收合側欄';
    }

    const compactBtn = document.getElementById('btn-toggle-compact');
    if (compactBtn) {
      const showCompact = scheduleViewMode === 'board-month' || scheduleViewMode === 'board-biweek';
      compactBtn.classList.toggle('hidden', !showCompact);
      compactBtn.classList.toggle('is-active', boardCompact);
      compactBtn.textContent = boardCompact ? '⇔ 標準卡片' : '⇔ 精簡多天';
    }
  }

  function syncViewModeButtons() {
    document.querySelectorAll('#view-mode-group .seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === scheduleViewMode);
    });
    const isBoard = scheduleViewMode.startsWith('board');
    document.getElementById('board-view-card').classList.toggle('hidden', !isBoard);
    document.getElementById('vertical-view-card').classList.toggle('hidden', isBoard);
    document.getElementById('week-nav-bar').classList.toggle('hidden', scheduleViewMode !== 'board-week' && scheduleViewMode !== 'board-biweek');
    document.getElementById('month-scroll-bar').classList.toggle('hidden', scheduleViewMode !== 'board-month');
    syncLayoutControls();
  }

  function syncBrushButtons() {
    document.querySelectorAll('#quick-brush-strip .brush-chip, #side-brush-list .side-brush-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.brush === activeBrush);
    });
  }

  function renderAll() {
    const m = getMonthData(currentYm);
    document.getElementById('subbar-admin-hours').textContent = `行政時數：${m.adminHours}h`;
    renderSummaryWidget();
    renderScheduleTab();
    renderRequestsTab();
    renderHoursTab();
    renderHistoryTab();
  }

  // ==================== IMG_1333 極簡摘要卡片 ====================
  function renderSummaryWidget() {
    const m = getMonthData(currentYm);
    const val = FS.validateSchedule(m);
    const lastLog = store.editLogs && store.editLogs[0];
    document.getElementById('widget-updated-time').textContent = lastLog ? lastLog.time.slice(5, 16) : shortNowStr();

    // 1. 排班檢核列
    const ruleRow = document.getElementById('widget-rule-row');
    if (val.errors.length > 0) {
      ruleRow.innerHTML = `<span class="w-warn">⚠️ 異常：${escapeHtml(val.errors.map((e) => e.message).join('、'))}</span>`;
    } else if (val.warnings.length > 0) {
      ruleRow.innerHTML = `<span class="w-ok">每日皆 ≥1 人上班</span><span class="w-warn">提醒 ${val.warnings.length} 項：${escapeHtml(val.warnings[0].message)}</span>`;
    } else {
      ruleRow.innerHTML = `<span class="w-ok">✓ 全月稽核通過</span><span class="w-lbl">每日 ≥1 人上班 · 連上 ≤2 天 · 連休 ≥2 天</span>`;
    }

    // 2. 組員上班與多餘時數
    const hoursRow = document.getElementById('widget-hours-row');
    hoursRow.innerHTML = val.stats.map((s) => {
      const sign = s.excessHours >= 0 ? '+' : '';
      const balCls = s.remainingAfter12 < -12 ? 'w-warn' : 'w-strong';
      return `<span><span class="w-lbl">${s.employee.name}：</span><span class="${balCls}">${s.work}天 / 多餘${sign}${s.excessHours}h</span> <span class="w-lbl">(餘${s.remainingAfter12})</span></span>`;
    }).join('');

    // 3. 登入者本月上班日清單 & 當月已填需求數
    const myIdx = currentUser ? ['EMP1', 'EMP2', 'EMP3'].indexOf(currentUser.id) : 0;
    const focusIdx = myIdx >= 0 ? myIdx : 0;
    const focusEmp = m.employees[focusIdx];
    const workDates = m.days
      .filter((d) => !(d.shifts[focusIdx] || '').trim())
      .map((d) => `${m.month}/${d.day}(${d.weekday})`);
    let reqCount = 0;
    m.days.forEach((d) => {
      for (let e = 0; e < 3; e++) {
        if (d.reqOff[e] || d.reqOn[e]) reqCount++;
      }
    });
    const previewDates = workDates.slice(0, 8).join('、') + (workDates.length > 8 ? ` …共 ${workDates.length} 天` : '');
    document.getElementById('widget-my-row').innerHTML = `
      <span><span class="w-lbl">${focusEmp.name}上班日：</span><span class="w-strong">${previewDates || '尚無'}</span></span>
      <span><span class="w-lbl">全組需求標記：</span><span class="w-ok">${reqCount} 筆</span></span>
    `;
  }

  // ==================== TAB 1: 月班表（橫向看板 + 直向月表 + 快速筆刷） ====================
  function shiftCardMeta(val, isCompact) {
    if (!val) {
      return isCompact
        ? { cls: 'type-work', title: '上班', sub: '22h', footer: '執勤' }
        : { cls: 'type-work', title: '🔥 上班', sub: '22 小時', footer: '執勤班' };
    }
    if (val.startsWith('補')) {
      return isCompact
        ? { cls: 'type-comp', title: '補休', sub: '+12h', footer: '補休' }
        : { cls: 'type-comp', title: '補 補休', sub: '+12 小時', footer: '補休假' };
    }
    if (val.startsWith('休')) {
      return isCompact
        ? { cls: 'type-annual', title: '特休', sub: '+8h', footer: '特休' }
        : { cls: 'type-annual', title: '休 特休', sub: '+8 小時', footer: '特休假' };
    }
    if (val.startsWith('公')) {
      return isCompact
        ? { cls: 'type-official', title: '公假', sub: '+8h', footer: '公差' }
        : { cls: 'type-official', title: '公 公假', sub: '+8 小時', footer: '公差／訓' };
    }
    return isCompact
      ? { cls: 'type-rot', title: '輪休', sub: '0h', footer: '輪休' }
      : { cls: 'type-rot', title: '○ 輪休', sub: '0 小時', footer: '基本輪休' };
  }

  function shiftClass(val) {
    if (!val) return 'shift-work';
    if (val.startsWith('休')) return 'shift-annual';
    if (val.startsWith('補')) return 'shift-comp';
    if (val.startsWith('公')) return 'shift-official';
    return 'shift-rot';
  }

  function renderScheduleTab() {
    syncViewModeButtons();
    if (scheduleViewMode.startsWith('board')) {
      renderBoardSchedule();
    } else {
      renderVerticalSchedule();
    }
  }

  // 橫向雙層卡片看板（支援 週 / 雙週(上下半月) / 全月 + 精簡多天模式）
  function renderBoardSchedule() {
    const m = getMonthData(currentYm);
    const val = FS.validateSchedule(m);
    const isWeek = scheduleViewMode === 'board-week';
    const isBiweek = scheduleViewMode === 'board-biweek';
    const isMonth = scheduleViewMode === 'board-month';
    const useCompact = boardCompact && (isMonth || isBiweek);

    let startDay = 0;
    let endDay = m.daysInMonth;

    if (isWeek) {
      const maxWeekIdx = Math.ceil(m.daysInMonth / 7) - 1;
      if (boardWeekOffset > maxWeekIdx) boardWeekOffset = maxWeekIdx;
      if (boardWeekOffset < 0) boardWeekOffset = 0;
      startDay = boardWeekOffset * 7;
      endDay = Math.min(m.daysInMonth, startDay + 7);
      document.getElementById('week-range-label').textContent =
        `${m.year}-${String(m.month).padStart(2, '0')}-${String(startDay + 1).padStart(2, '0')} ~ ${String(endDay).padStart(2, '0')}（第 ${boardWeekOffset + 1} 週）`;
      document.getElementById('btn-prev-week').textContent = '◀ 上一週';
      document.getElementById('btn-next-week').textContent = '下一週 ▶';
      document.getElementById('btn-prev-week').disabled = boardWeekOffset === 0;
      document.getElementById('btn-next-week').disabled = boardWeekOffset >= maxWeekIdx;
    } else if (isBiweek) {
      if (boardWeekOffset > 1) boardWeekOffset = 1;
      if (boardWeekOffset < 0) boardWeekOffset = 0;
      startDay = boardWeekOffset === 0 ? 0 : 15;
      endDay = boardWeekOffset === 0 ? Math.min(15, m.daysInMonth) : m.daysInMonth;
      document.getElementById('week-range-label').textContent =
        `${m.year}-${String(m.month).padStart(2, '0')}-${String(startDay + 1).padStart(2, '0')} ~ ${String(endDay).padStart(2, '0')}（${boardWeekOffset === 0 ? '上半月 15天' : `下半月 ${endDay - startDay}天`}）`;
      document.getElementById('btn-prev-week').textContent = '◀ 上半月';
      document.getElementById('btn-next-week').textContent = '下半月 ▶';
      document.getElementById('btn-prev-week').disabled = boardWeekOffset === 0;
      document.getElementById('btn-next-week').disabled = boardWeekOffset >= 1;
    }

    const sliceDays = m.days.slice(startDay, endDay);

    const table = document.getElementById('board-table');
    table.classList.toggle('biweek-span', isBiweek);
    table.classList.toggle('month-span', isMonth);
    table.classList.toggle('compact-mode', useCompact);

    // 表頭：左側員工資訊欄 + 右側日期欄
    const thead = document.getElementById('board-thead');
    thead.innerHTML = '';
    const trHead = document.createElement('tr');
    const thLeft = document.createElement('th');
    thLeft.className = 'sticky-col';
    thLeft.innerHTML = useCompact ? '組員摘要' : '組員與稽核摘要';
    trHead.appendChild(thLeft);

    sliceDays.forEach((d) => {
      const th = document.createElement('th');
      if (d.isWeekend) th.className = 'is-wknd';
      th.innerHTML = useCompact
        ? `<div>週${d.weekday}</div><div class="tabular" style="font-size:11px;margin-top:1px;">${m.month}/${d.day}</div>`
        : `<div>星期${d.weekday}</div><div class="tabular" style="font-size:11.5px;margin-top:1px;">${String(m.month).padStart(2, '0')}/${String(d.day).padStart(2, '0')}</div>`;
      trHead.appendChild(th);
    });
    thead.appendChild(trHead);

    // 內容列：每位同仁一列（仿 IMG_1334）
    const tbody = document.getElementById('board-tbody');
    tbody.innerHTML = '';

    m.employees.forEach((emp, eIdx) => {
      const st = val.stats[eIdx];
      const empWarnings = val.warnings.filter((w) => w.empIndex === eIdx);
      const isPass = empWarnings.length === 0 && st.remainingAfter12 >= -12;

      const tr = document.createElement('tr');
      const tdLeft = document.createElement('td');
      tdLeft.className = 'sticky-col';
      const balSign = st.afterOvertime >= 0 ? '+' : '';
      tdLeft.innerHTML = `
        <div class="emp-sidebar-cell">
          <div class="emp-id-col">
            <div class="emp-id-top">
              <span class="avatar-circle avatar-${eIdx}">${emp.short || emp.name.slice(-1)}</span>
              <div>
                <div class="emp-name-sm">${emp.name}</div>
                <div class="emp-code-sm">${emp.title}</div>
              </div>
            </div>
            <div>
              <span class="audit-pill ${isPass ? 'pass' : 'fail'}" title="${empWarnings.map((w) => w.message).join('\n')}">
                ${isPass ? (useCompact ? '✓ 通過' : '✓ 稽核通過') : (useCompact ? '✕ 提醒' : '✕ 稽核提醒')}
              </span>
            </div>
            <div>
              <span class="audit-pill soft tabular">${useCompact ? `加班${emp.maxOvertime}h` : `加班上限 ${emp.maxOvertime}h`}</span>
            </div>
          </div>
          <div class="emp-mini-stats tabular">
            <div>上${st.work}</div>
            <div>補${st.comp} 休${st.annual}</div>
            <div>${st.totalHours}時</div>
            <span class="balance-dot ${st.remainingAfter12 < -12 ? 'neg' : ''}" title="扣除可報加班後結餘">${balSign}${st.afterOvertime}</span>
          </div>
        </div>
      `;
      tr.appendChild(tdLeft);

      sliceDays.forEach((dayObj) => {
        const dIdx = dayObj.day - 1;
        const td = document.createElement('td');
        const shiftVal = (dayObj.shifts[eIdx] || '').trim();
        const meta = shiftCardMeta(shiftVal, useCompact);
        const workCount = dayObj.shifts.filter((s) => !(s || '').trim()).length;
        const hasOff = !!(dayObj.reqOff[eIdx] || '').trim();
        const hasOn = !!(dayObj.reqOn[eIdx] || '').trim();

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `board-cell-btn ${meta.cls}${workCount === 0 ? ' is-zero-day' : ''}`;
        btn.setAttribute('aria-label', `${dayObj.day}日 ${emp.name} ${shiftVal || '上班'}`);
        if (dayObj.note) btn.title = `${m.month}/${dayObj.day}(${dayObj.weekday}) ${emp.name}：${meta.title}｜備註：${dayObj.note}`;

        const footerText = dayObj.note ? (useCompact ? dayObj.note : `${meta.footer} · ${dayObj.note}`) : meta.footer;
        btn.innerHTML = `
          <div class="board-card-body">
            <div class="board-card-title">${meta.title}</div>
            <div class="board-card-sub tabular">${meta.sub}</div>
          </div>
          <div class="board-card-footer">${escapeHtml(footerText)}</div>
          ${hasOff ? `<span class="req-dot off" title="不可上班需求：${escapeHtml(dayObj.reqOff[eIdx])}"></span>` : ''}
          ${hasOn ? '<span class="req-dot on" title="需要上班需求"></span>' : ''}
        `;
        btn.addEventListener('click', () => handleCellClick(dIdx, eIdx));
        td.appendChild(btn);
        tr.appendChild(td);
      });

      tbody.appendChild(tr);
    });

    // 底部每日上班人數檢核列
    const trStaff = document.createElement('tr');
    trStaff.className = 'board-staff-row';
    const tdStLeft = document.createElement('td');
    tdStLeft.className = 'sticky-col';
    tdStLeft.style.textAlign = 'left';
    tdStLeft.style.paddingLeft = '12px';
    tdStLeft.textContent = useCompact ? '上班人數(≥1)' : '每日上班人數（須 ≥ 1）';
    trStaff.appendChild(tdStLeft);

    sliceDays.forEach((d) => {
      const cnt = d.shifts.filter((s) => !(s || '').trim()).length;
      const td = document.createElement('td');
      const cls = cnt === 0 ? 'zero' : (cnt >= 2 ? 'ok-spare' : '');
      td.innerHTML = `<span class="staff-badge tabular ${cls}">${useCompact ? cnt : `${cnt} 人`}</span>`;
      trStaff.appendChild(td);
    });
    tbody.appendChild(trStaff);
  }

  // 直向月表（單手直滑、空白＝上班對照 Google 試算表）
  function renderVerticalSchedule() {
    const m = getMonthData(currentYm);
    document.getElementById('schedule-heading').textContent = `${FS.formatYmLabel(currentYm)} 排班表`;
    m.employees.forEach((emp, i) => {
      document.getElementById(`th-emp-${i}`).textContent = emp.name;
    });

    const tbody = document.getElementById('schedule-tbody');
    tbody.innerHTML = '';

    m.days.forEach((dayObj, dIdx) => {
      const workCount = dayObj.shifts.filter((s) => !(s || '').trim()).length;
      const tr = document.createElement('tr');
      if (dayObj.isWeekend) tr.classList.add('is-weekend');
      if (workCount === 0) tr.classList.add('is-zero-staff');

      const tdDate = document.createElement('td');
      tdDate.className = 'date-cell tabular';
      tdDate.innerHTML = `<span>${dayObj.day}</span><span class="date-dow">(${dayObj.weekday})</span>`;
      tr.appendChild(tdDate);

      for (let e = 0; e < 3; e++) {
        const td = document.createElement('td');
        const val = (dayObj.shifts[e] || '').trim();
        const hasOff = !!(dayObj.reqOff[e] || '').trim();
        const hasOn = !!(dayObj.reqOn[e] || '').trim();

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `shift-btn ${shiftClass(val)}`;
        btn.setAttribute('aria-label', `${dayObj.day}日 ${m.employees[e].name} ${val || '上班'}`);
        btn.innerHTML = `
          <span>${val || '上班'}</span>
          ${hasOff ? `<span class="req-dot off" title="不可上班需求：${escapeHtml(dayObj.reqOff[e])}"></span>` : ''}
          ${hasOn ? '<span class="req-dot on" title="需要上班需求"></span>' : ''}
        `;
        btn.addEventListener('click', () => handleCellClick(dIdx, e));
        td.appendChild(btn);
        tr.appendChild(td);
      }

      const tdStaff = document.createElement('td');
      const badgeCls = workCount === 0 ? 'zero' : (workCount >= 2 ? 'ok-spare' : '');
      tdStaff.innerHTML = `<span class="staff-badge tabular ${badgeCls}">${workCount}</span>`;
      tr.appendChild(tdStaff);

      const tdNote = document.createElement('td');
      tdNote.className = 'note-cell';
      tdNote.innerHTML = dayObj.note ? escapeHtml(dayObj.note) : '<span class="note-placeholder">—</span>';
      tdNote.addEventListener('click', () => openCellEditor(dIdx, 0));
      tr.appendChild(tdNote);

      tbody.appendChild(tr);
    });
  }

  // 根據目前是否開啟「快速排班筆刷」決定單擊行為
  async function handleCellClick(dayIndex, empIndex) {
    if (activeBrush === 'modal') {
      openCellEditor(dayIndex, empIndex);
      return;
    }
    const m = getMonthData(currentYm);
    const dayObj = m.days[dayIndex];
    const emp = m.employees[empIndex];
    const oldVal = (dayObj.shifts[empIndex] || '').trim();
    const newVal = activeBrush;

    if (oldVal === newVal) return;

    // 防呆提醒：若筆刷改完變 0 人上班
    const sim = [...dayObj.shifts];
    sim[empIndex] = newVal;
    const staffCount = sim.filter((s) => !(s || '').trim()).length;
    if (staffCount === 0) {
      showToast(`⚠️ 提醒：${m.month}/${dayObj.day} 改為「${newVal}」後當日將為 0 人上班！`);
    }

    dayObj.shifts[empIndex] = newVal;
    const dateTag = `${currentYm.slice(0, 3)}/${currentYm.slice(3, 5)}/${String(dayObj.day).padStart(2, '0')}`;
    addLocalEditLog(
      currentYm,
      currentUser.name,
      '快速筆刷排班',
      dateTag,
      emp.name,
      oldVal || '上班(空白)',
      newVal || '上班(空白)',
      '使用快速排班筆刷修改'
    );
    saveLocalStore();
    renderAll();

    if (apiUrl) {
      try {
        await apiCall({
          action: 'updateCell',
          ym: currentYm,
          day: dayObj.day,
          empIndex,
          value: newVal,
          reason: '快速筆刷排班',
          operator: currentUser.name
        });
      } catch (err) {
        showToast('⚠️ 試算表同步失敗：' + err.message);
      }
    }
  }

  function openCellEditor(dayIndex, empIndex) {
    const m = getMonthData(currentYm);
    const dayObj = m.days[dayIndex];
    const emp = m.employees[empIndex];
    const curVal = (dayObj.shifts[empIndex] || '').trim();

    editingCell = { dayIndex, empIndex, selectedVal: curVal };
    document.getElementById('cell-modal-title').textContent =
      `${m.month}/${dayObj.day}（週${dayObj.weekday}）— ${emp.name}`;

    const reqInfo = document.getElementById('cell-req-info');
    const reqParts = [];
    if (dayObj.reqOff[empIndex]) reqParts.push(`🟡 該員填報不可上班（${dayObj.reqOff[empIndex]}）`);
    if (dayObj.reqOn[empIndex]) reqParts.push('🔵 該員填報需要上班');
    if (reqParts.length) {
      reqInfo.innerHTML = reqParts.join('<br>');
      reqInfo.classList.remove('hidden');
    } else {
      reqInfo.classList.add('hidden');
    }

    document.getElementById('cell-note-input').value = dayObj.note || '';
    document.getElementById('cell-reason-input').value = '';
    updateCellShiftSelection(curVal);
    openModal('modal-cell');
  }

  function updateCellShiftSelection(val) {
    editingCell.selectedVal = val;
    document.querySelectorAll('#cell-shift-grid .shift-opt').forEach((btn) => {
      btn.classList.toggle('selected', btn.dataset.val === val);
    });
    const m = getMonthData(currentYm);
    const dayObj = m.days[editingCell.dayIndex];
    const simShifts = [...dayObj.shifts];
    simShifts[editingCell.empIndex] = val;
    const staffCount = simShifts.filter((s) => !(s || '').trim()).length;
    const warnEl = document.getElementById('cell-warning');
    if (staffCount === 0) {
      warnEl.textContent = '⚠️ 注意：若改為休假，當天將變成「0 人上班」，違反每日至少 1 人上班規定！';
      warnEl.classList.remove('hidden');
    } else {
      warnEl.classList.add('hidden');
    }
  }

  async function saveCellEdit() {
    if (!editingCell) return;
    const { dayIndex, empIndex, selectedVal } = editingCell;
    const m = getMonthData(currentYm);
    const dayObj = m.days[dayIndex];
    const emp = m.employees[empIndex];
    const oldVal = (dayObj.shifts[empIndex] || '').trim();
    const newNote = document.getElementById('cell-note-input').value.trim();
    const reason = document.getElementById('cell-reason-input').value.trim() || '手動修改班別';
    const oldNote = dayObj.note || '';
    const dateTag = `${currentYm.slice(0, 3)}/${currentYm.slice(3, 5)}/${String(dayObj.day).padStart(2, '0')}`;

    if (oldVal !== selectedVal) {
      dayObj.shifts[empIndex] = selectedVal;
      addLocalEditLog(currentYm, currentUser.name, '手動修改班表', dateTag, emp.name, oldVal || '上班(空白)', selectedVal || '上班(空白)', reason);
    }
    if (oldNote !== newNote) {
      dayObj.note = newNote;
      addLocalEditLog(currentYm, currentUser.name, '修改備註', dateTag, '備註欄', oldNote || '(空)', newNote || '(空)', reason);
    }
    saveLocalStore();
    closeModal('modal-cell');
    renderAll();

    if (apiUrl) {
      try {
        showToast('正在同步至 Google 試算表...');
        await apiCall({
          action: 'updateCell', ym: currentYm, day: dayObj.day,
          empIndex, value: selectedVal, note: newNote, reason, operator: currentUser.name
        });
        showToast('✅ 已更新並同步至 Google 試算表');
      } catch (err) {
        showToast('⚠️ 本地已更新，但試算表同步失敗：' + err.message);
      }
    } else {
      showToast('✅ 已修改班表並寫入編輯歷程');
    }
  }

  // ==================== TAB 2: 員工預排需求（三人同表協作 ＋ 上下堆疊統計） ====================
  function resetRequestDraft() {
    const m = getMonthData(currentYm);
    draftReqOff = [0, 1, 2].map((e) => m.days.map((d) => d.reqOff[e] || ''));
    draftReqOn = [0, 1, 2].map((e) => m.days.map((d) => d.reqOn[e] || ''));
  }

  function applyReqModeToCell(empIdx, dayIdx) {
    const m = getMonthData(currentYm);
    const dayNum = dayIdx + 1;

    if (reqMode === 'clear') {
      draftReqOff[empIdx][dayIdx] = '';
      draftReqOn[empIdx][dayIdx] = '';
    } else if (reqMode === 'on') {
      if (draftReqOn[empIdx][dayIdx]) {
        draftReqOn[empIdx][dayIdx] = '';
      } else {
        draftReqOn[empIdx][dayIdx] = '上班';
        draftReqOff[empIdx][dayIdx] = '';
      }
    } else if (reqMode.startsWith('off-')) {
      const sym = reqMode.split('-')[1];
      if (draftReqOff[empIdx][dayIdx] === sym) {
        draftReqOff[empIdx][dayIdx] = '';
      } else {
        // 檢查另兩人是否都已標記不可上班
        let otherOff = 0;
        for (let e = 0; e < 3; e++) {
          if (e !== empIdx && draftReqOff[e][dayIdx]) otherOff++;
        }
        if (otherOff >= 2) {
          showToast(`⚠️ 撞期提醒：${dayNum}日另 2 位組員皆已排休，3 人同休會違反每日 ≥1 人上班！`);
        }
        draftReqOff[empIdx][dayIdx] = sym;
        draftReqOn[empIdx][dayIdx] = '';
      }
    }
    renderRequestsTab();
  }

  function renderRequestsTab() {
    const m = getMonthData(currentYm);
    if (!draftReqOff[0] || draftReqOff[0].length !== m.daysInMonth) {
      resetRequestDraft();
    }

    // 1. 僅在月曆模式下顯示人員膠囊（月看板／並排表直接點擊該員列即可標記）
    const empCtrlWrap = document.getElementById('req-emp-controls-wrap');
    if (empCtrlWrap) empCtrlWrap.classList.toggle('hidden', reqViewMode !== 'calendar');

    const pillsWrap = document.getElementById('req-emp-pills');
    pillsWrap.innerHTML = '';
    m.employees.forEach((emp, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'req-emp-pill' + (i === reqEmpIndex ? ' active' : '');
      btn.dataset.emp = String(i);
      btn.innerHTML = `
        <span class="mini-ava">${emp.short || emp.name.slice(-1)}</span>
        <span>${emp.name}</span>
      `;
      btn.addEventListener('click', () => {
        reqEmpIndex = i;
        renderRequestsTab();
      });
      pillsWrap.appendChild(btn);
    });

    // 2. 同步檢視切換按鈕（月看板 / 月曆協作 / 三人並排表）
    document.querySelectorAll('#req-view-group .seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.reqView === reqViewMode);
    });
    const boardWrap = document.getElementById('request-board-wrap');
    const calEl = document.getElementById('request-calendar');
    const tableWrap = document.getElementById('request-table-wrap');
    boardWrap.classList.toggle('hidden', reqViewMode !== 'board');
    calEl.classList.toggle('hidden', reqViewMode !== 'calendar');
    tableWrap.classList.toggle('hidden', reqViewMode !== 'table');

    // 3A. 渲染三人橫向全月需求看板（與排班表月看板一致，一眼可見全月 31 天）
    if (reqViewMode === 'board') {
      const thead = document.getElementById('req-board-thead');
      const tbody = document.getElementById('req-board-tbody');
      thead.innerHTML = '';
      tbody.innerHTML = '';

      // 每日排休人數預先計算（供表頭與底部狀態列標示撞期／剩1）
      const dayOffCounts = m.days.map((_, i) => {
        let c = 0;
        for (let e = 0; e < 3; e++) if (draftReqOff[e][i]) c++;
        return c;
      });

      // 表頭列：組員欄 ＋ 1..31 日期／星期
      const trHead = document.createElement('tr');
      const thEmp = document.createElement('th');
      thEmp.className = 'sticky-col';
      thEmp.textContent = '組員 / 日期';
      trHead.appendChild(thEmp);

      m.days.forEach((d, i) => {
        const th = document.createElement('th');
        if (d.isWeekend) th.classList.add('is-wknd');
        if (dayOffCounts[i] >= 3) th.classList.add('is-clash-col');
        th.innerHTML = `<div class="tabular" style="font-size:12px;">${d.day}</div><div style="font-size:10px;opacity:0.85;">${d.weekday}</div>`;
        trHead.appendChild(th);
      });
      thead.appendChild(trHead);

      // 三位組員橫列
      m.employees.forEach((emp, e) => {
        let empOffCnt = 0;
        let empOnCnt = 0;
        let empDirty = 0;
        for (let i = 0; i < m.daysInMonth; i++) {
          if (draftReqOff[e][i]) empOffCnt++;
          if (draftReqOn[e][i]) empOnCnt++;
          if ((draftReqOff[e][i] || '') !== (m.days[i].reqOff[e] || '') || (draftReqOn[e][i] || '') !== (m.days[i].reqOn[e] || '')) {
            empDirty++;
          }
        }

        const tr = document.createElement('tr');
        const tdLeft = document.createElement('td');
        tdLeft.className = 'sticky-col';
        tdLeft.innerHTML = `
          <div class="req-board-emp-cell">
            <span class="avatar-circle avatar-${e}">${emp.short || emp.name.slice(-1)}</span>
            <div style="min-width:0;">
              <div class="req-board-emp-name">${emp.name}</div>
              <div class="req-board-emp-meta tabular">休${empOffCnt} · 上${empOnCnt}${empDirty ? ` <span style="color:#D97706;font-weight:800;">●</span>` : ''}</div>
            </div>
          </div>
        `;
        tr.appendChild(tdLeft);

        m.days.forEach((dayObj, i) => {
          const td = document.createElement('td');
          if (dayOffCounts[i] >= 3) td.classList.add('is-clash-col');

          const offVal = draftReqOff[e][i] || '';
          const onVal = draftReqOn[e][i] || '';
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `req-board-cell emp-${e}` +
            (offVal ? ' kind-off' : onVal ? ' kind-on' : '') +
            (offVal && dayOffCounts[i] >= 3 ? ' is-clash-cell' : '');
          btn.setAttribute('aria-label', `${emp.name} ${m.month}/${dayObj.day} ${offVal ? '不可上班:' + offVal : onVal ? '需要上班' : '未標記'}`);
          btn.title = `${emp.name}｜${m.month}/${dayObj.day}(${dayObj.weekday})：${offVal ? '不可上班（' + offVal + '）' : onVal ? '需要上班' : '點擊標記'}`;

          if (offVal) {
            const footCls = ['休', '補', '公', '○'].includes(offVal) ? `f-${offVal}` : 'f-○';
            btn.innerHTML = `<span class="rb-body">${escapeHtml(offVal)}</span><span class="rb-foot ${footCls}">排休</span>`;
          } else if (onVal) {
            btn.innerHTML = `<span class="rb-body">✓</span><span class="rb-foot">需上</span>`;
          } else {
            btn.innerHTML = `<span class="rb-empty">+</span>`;
          }

          btn.addEventListener('click', () => {
            reqEmpIndex = e;
            applyReqModeToCell(e, i);
          });
          td.appendChild(btn);
          tr.appendChild(td);
        });

        tbody.appendChild(tr);
      });

      // 底部協調狀態列（一眼看哪天剩1人或3人撞期）
      const trSt = document.createElement('tr');
      trSt.className = 'req-board-status-row';
      const tdStLeft = document.createElement('td');
      tdStLeft.className = 'sticky-col';
      tdStLeft.textContent = '每日協調狀態';
      trSt.appendChild(tdStLeft);

      m.days.forEach((d, i) => {
        const td = document.createElement('td');
        const c = dayOffCounts[i];
        if (c >= 3) {
          td.classList.add('is-clash-col');
          td.innerHTML = `<span class="req-day-pill clash" title="${d.day}日 3人皆排休撞期！">撞</span>`;
        } else if (c === 2) {
          td.innerHTML = `<span class="req-day-pill tight" title="${d.day}日 2人排休，僅剩1人可上班">剩1</span>`;
        } else {
          td.innerHTML = `<span class="req-day-pill ok tabular" title="${d.day}日 可上班人數充足">${3 - c}</span>`;
        }
        trSt.appendChild(td);
      });
      tbody.appendChild(trSt);
    } else if (reqViewMode === 'calendar') {
      calEl.innerHTML = '';
      FS.WEEKDAYS.forEach((w, idx) => {
        const h = document.createElement('div');
        h.className = 'cal-dow' + (idx === 0 ? ' sun' : idx === 6 ? ' sat' : '');
        h.textContent = w;
        calEl.appendChild(h);
      });

      const firstDow = new Date(m.year, m.month - 1, 1).getDay();
      for (let k = 0; k < firstDow; k++) {
        const empty = document.createElement('div');
        empty.className = 'cal-day empty';
        calEl.appendChild(empty);
      }

      m.days.forEach((dayObj, i) => {
        let offCnt = 0;
        for (let e = 0; e < 3; e++) {
          if (draftReqOff[e][i]) offCnt++;
        }

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cal-day';
        if (dayObj.isWeekend) btn.classList.add('weekend');
        if (offCnt === 2) btn.classList.add('has-tight');
        if (offCnt >= 3) btn.classList.add('conflict-risk');

        const statusBadge = offCnt >= 3
          ? '<span class="cal-status-mini clash">撞期</span>'
          : (offCnt === 2 ? '<span class="cal-status-mini tight">剩1</span>' : '');

        // 每天格內同時列出三位組員各自獨立底色的需求列
        const triRowsHtml = m.employees.map((emp, e) => {
          const shortN = emp.short || emp.name.slice(-1);
          const offVal = draftReqOff[e][i] || '';
          const onVal = draftReqOn[e][i] || '';
          if (offVal) {
            const symCls = ['休', '補', '公', '○'].includes(offVal) ? `s-${offVal}` : 's-○';
            return `<div class="tri-slot emp-${e} kind-off"><span>${shortN}</span><span class="tri-sym ${symCls}">${escapeHtml(offVal)}</span></div>`;
          }
          if (onVal) {
            return `<div class="tri-slot emp-${e} kind-on"><span>${shortN}</span><span class="tri-sym s-on">✓上</span></div>`;
          }
          return `<div class="tri-slot is-empty"><span>${shortN}</span><span>·</span></div>`;
        }).join('');

        btn.innerHTML = `
          <div class="cal-day-head">
            <span class="cal-num tabular">${dayObj.day}</span>
            ${statusBadge}
          </div>
          <div class="cal-tri-rows">${triRowsHtml}</div>
        `;

        btn.addEventListener('click', () => applyReqModeToCell(reqEmpIndex, i));
        calEl.appendChild(btn);
      });
    } else {
      // 3B. 渲染三人並排直向協調表（點擊任一人的格子即直接標記該員）
      m.employees.forEach((emp, e) => {
        document.getElementById(`req-th-${e}`).textContent = emp.name;
      });
      const tbody = document.getElementById('request-table-tbody');
      tbody.innerHTML = '';

      m.days.forEach((dayObj, i) => {
        let offCnt = 0;
        for (let e = 0; e < 3; e++) {
          if (draftReqOff[e][i]) offCnt++;
        }

        const tr = document.createElement('tr');
        if (dayObj.isWeekend) tr.classList.add('is-weekend');
        if (offCnt >= 3) tr.classList.add('is-clash');

        const tdDate = document.createElement('td');
        tdDate.className = 'date-cell tabular';
        tdDate.innerHTML = `<span>${dayObj.day}</span><span class="date-dow">(${dayObj.weekday})</span>`;
        tr.appendChild(tdDate);

        for (let e = 0; e < 3; e++) {
          const td = document.createElement('td');
          const offVal = draftReqOff[e][i] || '';
          const onVal = draftReqOn[e][i] || '';
          const cellBtn = document.createElement('button');
          cellBtn.type = 'button';
          cellBtn.className = `req-cell-btn emp-${e}` + (offVal ? ' kind-off' : onVal ? ' kind-on' : '');
          if (offVal) {
            const symCls = ['休', '補', '公', '○'].includes(offVal) ? `s-${offVal}` : 's-○';
            cellBtn.innerHTML = `<span>不可上班</span><span class="tri-sym ${symCls}">${escapeHtml(offVal)}</span>`;
          } else if (onVal) {
            cellBtn.innerHTML = `<span>✓ 需要上班</span>`;
          } else {
            cellBtn.innerHTML = `<span style="color:#CBD5E1;font-weight:500;">—</span>`;
          }
          cellBtn.addEventListener('click', () => {
            reqEmpIndex = e;
            applyReqModeToCell(e, i);
          });
          td.appendChild(cellBtn);
          tr.appendChild(td);
        }

        const tdStatus = document.createElement('td');
        if (offCnt >= 3) {
          tdStatus.innerHTML = '<span class="staff-badge zero">撞期</span>';
        } else if (offCnt === 2) {
          tdStatus.innerHTML = '<span class="cal-status-mini tight">剩1人</span>';
        } else {
          tdStatus.innerHTML = '<span class="staff-badge ok-spare">OK</span>';
        }
        tr.appendChild(tdStatus);
        tbody.appendChild(tr);
      });
    }

    // 4. 下方欄位：三人上下堆疊本月待提交需求摘要（參考 image.png + image_2.png）
    const clashDays = [];
    for (let i = 0; i < m.daysInMonth; i++) {
      let c = 0;
      for (let e = 0; e < 3; e++) if (draftReqOff[e][i]) c++;
      if (c >= 3) clashDays.push(`${i + 1}日(${m.days[i].weekday})`);
    }

    let totalDirty = 0;
    const stackItemsHtml = m.employees.map((emp, e) => {
      const offList = [];
      const onList = [];
      const typeCounts = { 休: 0, 補: 0, 公: 0, '○': 0 };
      let dirtyCount = 0;

      for (let i = 0; i < m.daysInMonth; i++) {
        const dOff = draftReqOff[e][i] || '';
        const dOn = draftReqOn[e][i] || '';
        const sOff = m.days[i].reqOff[e] || '';
        const sOn = m.days[i].reqOn[e] || '';
        if (dOff !== sOff || dOn !== sOn) dirtyCount++;
        if (dOff) {
          offList.push(`${i + 1}日(${dOff})`);
          if (typeCounts[dOff] !== undefined) typeCounts[dOff]++;
          else typeCounts['○']++;
        }
        if (dOn) onList.push(`${i + 1}日`);
      }
      totalDirty += dirtyCount;

      const breakdownStr = `特休 ${typeCounts['休']} ｜ 補休 ${typeCounts['補']} ｜ 公假 ${typeCounts['公']} ｜ 輪休 ${typeCounts['○']}`;
      return `
        <div class="req-stack-item emp-${e}">
          <div class="req-stack-item-head">
            <span class="req-stack-name"><span class="req-stack-bar"></span>${emp.name} 本月待提交需求摘要</span>
            <span class="req-stack-counts tabular">
              排休 ${offList.length} 天 · 需上班 ${onList.length} 天
              ${dirtyCount > 0 ? `<span class="req-stack-dirty">未提交 ${dirtyCount} 項</span>` : ''}
            </span>
          </div>
          <div class="req-stack-line">
            <span class="rl-lbl">不可上班／想排休（${offList.length}天）：</span>
            <span class="${offList.length ? 'rl-val' : 'rl-empty'} tabular">${offList.length ? offList.join('、') : '尚未選擇'}</span>
          </div>
          <div class="req-stack-line">
            <span class="rl-lbl">需要上班／想上班（${onList.length}天）：</span>
            <span class="${onList.length ? 'rl-on-val' : 'rl-empty'} tabular">${onList.length ? onList.join('、') : '尚未選擇'}</span>
          </div>
          <div class="req-stack-sub tabular">假別統計：${breakdownStr}</div>
        </div>
      `;
    }).join('');

    const clashBanner = clashDays.length
      ? `<div class="req-stack-clash-alert">⚠️ 偵測到 3 人同日排休撞期：${clashDays.join('、')}（請協調至少 1 人改為上班或取消排休）</div>`
      : '';

    document.getElementById('req-summary-box').innerHTML = `
      <div class="req-stack-header">
        <span class="req-stack-title">本月待提交需求（三人同步對照統計）</span>
        <span class="req-stack-meta tabular">${FS.formatYmLabel(currentYm)}${totalDirty > 0 ? ` · 共 ${totalDirty} 處待提交` : ' · 已同步'}</span>
      </div>
      ${clashBanner}
      ${stackItemsHtml}
    `;
  }

  async function saveRequestsSubmit() {
    const m = getMonthData(currentYm);
    const reason = document.getElementById('req-reason-input').value.trim();
    const changedEmpIndices = [];

    for (let e = 0; e < 3; e++) {
      const empName = m.employees[e].name;
      const changedOff = [];
      const changedOn = [];
      const cleared = [];

      for (let i = 0; i < m.daysInMonth; i++) {
        const d = i + 1;
        const oldOff = m.days[i].reqOff[e] || '';
        const oldOn = m.days[i].reqOn[e] || '';
        const newOff = draftReqOff[e][i] || '';
        const newOn = draftReqOn[e][i] || '';

        const dateTag = `${currentYm.slice(0, 3)}/${currentYm.slice(3, 5)}/${String(d).padStart(2, '0')}`;
        if (newOff !== oldOff) {
          if (newOff) changedOff.push(`${dateTag}(${newOff})`);
          else if (oldOff) cleared.push(`${dateTag}(取消休:${oldOff})`);
        }
        if (newOn !== oldOn) {
          if (newOn) changedOn.push(`${dateTag}(需上班)`);
          else if (oldOn) cleared.push(`${dateTag}(取消需上班)`);
        }

        m.days[i].reqOff[e] = newOff;
        m.days[i].reqOn[e] = newOn;
      }

      if (changedOff.length || changedOn.length || cleared.length) {
        changedEmpIndices.push(e);
        if (changedOff.length) addLocalRequestLog(currentYm, empName, '提出排休需求', changedOff.join(', '), '不可上班／想排休', reason, '待排班');
        if (changedOn.length) addLocalRequestLog(currentYm, empName, '提出上班需求', changedOn.join(', '), '需要上班／想上班', reason, '待排班');
        if (cleared.length) addLocalRequestLog(currentYm, empName, '取消／調整需求', cleared.join(', '), '清除原需求', reason, '已取消');

        const summary = [...changedOff, ...changedOn, ...cleared].join('、');
        addLocalEditLog(currentYm, currentUser.name, '提交排班需求', '多日', empName, '-', summary, reason || '三人同表協調提交');
      }
    }

    if (!changedEmpIndices.length) {
      showToast('三人需求內容目前沒有新變更');
      return;
    }

    saveLocalStore();
    document.getElementById('req-reason-input').value = '';
    renderAll();

    if (apiUrl) {
      try {
        showToast(`正在同步 ${changedEmpIndices.length} 位組員需求至 Google 試算表...`);
        for (const e of changedEmpIndices) {
          await apiCall({
            action: 'saveRequests',
            ym: currentYm,
            empIndex: e,
            reqOff: draftReqOff[e],
            reqOn: draftReqOn[e],
            reason,
            operator: currentUser.name
          });
        }
        showToast('✅ 已完成三人需求提交並同步至 Google 試算表與歷程！');
      } catch (err) {
        showToast('⚠️ 本地已記錄，試算表同步失敗：' + err.message);
      }
    } else {
      const names = changedEmpIndices.map((e) => m.employees[e].name).join('、');
      showToast(`✅ 已提交 ${names} 的需求並寫入「提出需求歷史」`);
    }
  }

  // ==================== TAB 3: 工時與加班統計 ====================
  function renderHoursTab() {
    const m = getMonthData(currentYm);
    document.getElementById('admin-hours-input').value = m.adminHours;
    const expData = FS.buildMonthlyExportData(m);
    const grid = document.getElementById('hours-grid');
    grid.innerHTML = '';

    expData.employeeSummaries.forEach((item, idx) => {
      const st = item.stats;
      const emp = item.employee;
      const isDanger = st.remainingAfter12 < -12;
      const isTight = !isDanger && st.remainingAfter12 < 0;
      const badgeCls = isDanger ? 'danger' : (isTight ? 'warn' : 'safe');
      const badgeTxt = isDanger ? '✕ 時數不足(<-12)' : (isTight ? '注意餘額' : '✓ 稽核通過');

      const workStr = `總計 ${item.workDays.length} 天 ${FS.formatDateBracket(item.workDays)}`;
      const compStr = `總計 ${item.compDays.length} 天 ${FS.formatDateBracket(item.compDays)}`;
      const annualStr = `總計 ${item.annualDays.length} 天 ${FS.formatDateBracket(item.annualDays)}`;
      const officialStr = `總計 ${item.officialDays.length} 天 ${FS.formatDateBracket(item.officialDays)}`;

      const card = document.createElement('div');
      card.className = 'emp-hour-card';
      card.innerHTML = `
        <div class="emp-card-top">
          <div style="display:flex;align-items:center;gap:10px;">
            <span class="avatar-circle avatar-${idx}">${emp.short || emp.name.slice(-1)}</span>
            <div>
              <div class="emp-card-name">${emp.name}</div>
              <div class="emp-card-title">${emp.title} · 基本目標 15 天</div>
            </div>
          </div>
          <span class="safety-badge ${badgeCls}">${badgeTxt}</span>
        </div>

        <div class="breakdown-grid tabular">
          <div class="b-cell"><div class="b-label">上班</div><div class="b-val">${st.work}</div><div class="b-sub">${st.workH}h</div></div>
          <div class="b-cell"><div class="b-label">輪休○</div><div class="b-val">${st.rot}</div><div class="b-sub">0h</div></div>
          <div class="b-cell"><div class="b-label">補休</div><div class="b-val">${st.comp}</div><div class="b-sub">+${st.compH}h</div></div>
          <div class="b-cell"><div class="b-label">特休</div><div class="b-val">${st.annual}</div><div class="b-sub">+${st.annualH}h</div></div>
          <div class="b-cell"><div class="b-label">公假</div><div class="b-val">${st.official}</div><div class="b-sub">+${st.officialH}h</div></div>
        </div>

        <div class="metric-rows tabular">
          <div class="metric-row"><span>當月總計時數</span><strong>${st.totalHours} 小時</strong></div>
          <div class="metric-row"><span>減：政府公告行政時數</span><span>－ ${st.adminHours} 小時</span></div>
          <div class="metric-row highlight"><span>多餘時數（扣行政時數）</span><strong>${st.excessHours >= 0 ? '+' : ''}${st.excessHours} 小時</strong></div>
          <div class="metric-row">
            <span>可報加班時數上限</span>
            <span style="display:inline-flex;align-items:center;gap:4px;">
              <input class="inline-num-input emp-ot-input tabular" data-emp-idx="${idx}" type="number" min="0" max="150" value="${emp.maxOvertime}" /> h
            </span>
          </div>
          <div class="metric-row"><span>扣可報加班後結餘</span><strong>${st.afterOvertime >= 0 ? '+' : ''}${st.afterOvertime} 小時</strong></div>
          <div class="metric-row final ${isDanger ? 'danger' : ''}">
            <span>剩餘時數（已扣12，不可小於 -12）</span>
            <strong>${st.remainingAfter12 >= 0 ? '+' : ''}${st.remainingAfter12} 小時</strong>
          </div>
        </div>

        <div class="emp-hour-dates tabular">
          <div class="exp-date-row">
            <span class="exp-date-tag work">🔥 上班</span>
            <span class="${item.workDays.length ? 'exp-date-list' : 'exp-date-empty'}">${workStr}</span>
          </div>
          <div class="exp-date-row">
            <span class="exp-date-tag comp">🟡 補休</span>
            <span class="${item.compDays.length ? 'exp-date-list' : 'exp-date-empty'}">${compStr}</span>
          </div>
          <div class="exp-date-row">
            <span class="exp-date-tag annual">🟢 特休</span>
            <span class="${item.annualDays.length ? 'exp-date-list' : 'exp-date-empty'}">${annualStr}</span>
          </div>
          ${item.officialDays.length ? `
            <div class="exp-date-row">
              <span class="exp-date-tag other">🔵 公假</span>
              <span class="exp-date-list">${officialStr}</span>
            </div>
          ` : ''}
        </div>
      `;
      grid.appendChild(card);
    });
  }

  async function saveHoursSettings() {
    const m = getMonthData(currentYm);
    const newAdminH = Number(document.getElementById('admin-hours-input').value) || 160;
    const oldAdminH = m.adminHours;

    const newOts = [];
    document.querySelectorAll('.emp-ot-input').forEach((inp) => {
      newOts[Number(inp.dataset.empIdx)] = Number(inp.value) || 0;
    });

    if (newAdminH !== oldAdminH) {
      m.adminHours = newAdminH;
      addLocalEditLog(currentYm, currentUser.name, '變更行政時數', '全月', '行政上班時數', `${oldAdminH}h`, `${newAdminH}h`, '手動調整政府公告行政時數');
    }

    m.employees.forEach((emp, i) => {
      if (newOts[i] !== undefined && newOts[i] !== emp.maxOvertime) {
        addLocalEditLog(currentYm, currentUser.name, '變更可報加班時數', '全月', emp.name, `${emp.maxOvertime}h`, `${newOts[i]}h`, '更新可報加班上限');
        emp.maxOvertime = newOts[i];
      }
    });

    saveLocalStore();
    renderAll();

    if (apiUrl) {
      try {
        await apiCall({
          action: 'updateMonthSettings', ym: currentYm,
          adminHours: newAdminH, maxOvertimes: newOts, operator: currentUser.name
        });
        showToast('✅ 時數設定已更新並同步至 Google 試算表');
      } catch (err) {
        showToast('⚠️ 本地已更新，試算表同步失敗：' + err.message);
      }
    } else {
      showToast('✅ 時數設定已更新並寫入歷程');
    }
  }

  // ==================== TAB 4: 更新歷程 ====================
  function renderHistoryTab() {
    document.getElementById('subtab-edit').classList.toggle('active', historySubtab === 'edit');
    document.getElementById('subtab-request').classList.toggle('active', historySubtab === 'request');

    const empFilter = document.getElementById('history-emp-filter').value;
    const ymFilter = document.getElementById('history-month-filter').value;
    const keyword = document.getElementById('history-search').value.trim().toLowerCase();
    const listEl = document.getElementById('history-list');
    listEl.innerHTML = '';

    if (historySubtab === 'edit') {
      const items = (store.editLogs || []).filter((l) => {
        if (empFilter && l.operator !== empFilter && l.affected !== empFilter) return false;
        if (ymFilter && l.ym !== ymFilter) return false;
        if (keyword) {
          const blob = `${l.operator} ${l.actionType} ${l.targetDate} ${l.affected} ${l.beforeVal} ${l.afterVal} ${l.note}`.toLowerCase();
          if (!blob.includes(keyword)) return false;
        }
        return true;
      });

      if (!items.length) {
        listEl.innerHTML = '<div class="log-card" style="text-align:center;color:var(--text-muted);">目前尚無符合條件的編輯歷史紀錄</div>';
        return;
      }

      items.forEach((l) => {
        const isAuto = l.actionType.includes('自動');
        const isReq = l.actionType.includes('需求');
        const badgeCls = isAuto ? 'auto' : (isReq ? 'req' : 'edit');
        const card = document.createElement('div');
        card.className = 'log-card' + (isAuto ? ' is-auto' : isReq ? ' is-req' : '');
        card.innerHTML = `
          <div class="log-top">
            <div>
              <span class="log-badge ${badgeCls}">${escapeHtml(l.actionType)}</span>
              <span style="font-size:12px;font-weight:700;margin-left:6px;color:var(--text-secondary);">${escapeHtml(l.ym)}</span>
            </div>
            <span class="log-time tabular">${escapeHtml(l.time)}</span>
          </div>
          <div class="log-main">${escapeHtml(l.operator)} → ${escapeHtml(l.affected)}（${escapeHtml(l.targetDate)}）</div>
          <div class="log-diff">
            <span>${escapeHtml(l.beforeVal)}</span>
            <strong>→</strong>
            <span style="color:var(--primary);font-weight:700;">${escapeHtml(l.afterVal)}</span>
          </div>
          ${l.note ? `<div class="log-note">備註：${escapeHtml(l.note)}</div>` : ''}
        `;
        listEl.appendChild(card);
      });
    } else {
      const items = (store.requestLogs || []).filter((r) => {
        if (empFilter && r.empName !== empFilter) return false;
        if (ymFilter && r.ym !== ymFilter) return false;
        if (keyword) {
          const blob = `${r.empName} ${r.actionType} ${r.targetDate} ${r.reqType} ${r.note} ${r.status}`.toLowerCase();
          if (!blob.includes(keyword)) return false;
        }
        return true;
      });

      if (!items.length) {
        listEl.innerHTML = '<div class="log-card" style="text-align:center;color:var(--text-muted);">目前尚無符合條件的提出需求歷史</div>';
        return;
      }

      items.forEach((r) => {
        const card = document.createElement('div');
        card.className = 'log-card is-req';
        card.innerHTML = `
          <div class="log-top">
            <div>
              <span class="log-badge req">${escapeHtml(r.actionType)}</span>
              <span style="font-size:12px;font-weight:700;margin-left:6px;color:var(--text-secondary);">${escapeHtml(r.ym)}</span>
            </div>
            <span class="log-time tabular">${escapeHtml(r.time)}</span>
          </div>
          <div class="log-main">${escapeHtml(r.empName)}｜${escapeHtml(r.reqType)}</div>
          <div class="log-diff">📅 日期：<strong>${escapeHtml(r.targetDate)}</strong></div>
          <div class="log-note">狀態：<strong>${escapeHtml(r.status || '已提交')}</strong>${r.note ? ' ｜ 事由：' + escapeHtml(r.note) : ''}</div>
        `;
        listEl.appendChild(card);
      });
    }
  }

  // ==================== 自動排假 Modal（支援 1. 亂數填空 / 2. 輪流填空） ====================
  let autoScheduleMode = 'round-robin'; // 'random' | 'round-robin'

  function syncAutoModeUI() {
    document.querySelectorAll('#auto-mode-grid .auto-mode-card').forEach((card) => {
      card.classList.toggle('active', card.dataset.autoMode === autoScheduleMode);
    });
    const isRandom = autoScheduleMode === 'random';
    document.getElementById('rr-order-row').classList.toggle('hidden', isRandom);
    document.getElementById('btn-run-preview').textContent = isRandom
      ? '🎲 重新亂數抽籤試算'
      : '🔍 輪流試算並預覽結果';
  }

  function openAutoModal() {
    autoPreviewResult = null;
    document.getElementById('auto-preview-result').classList.add('hidden');
    document.getElementById('btn-apply-auto').classList.add('hidden');
    syncAutoModeUI();
    openModal('modal-auto');
    runAutoPreview();
  }

  function runAutoPreview() {
    const m = getMonthData(currentYm);
    const includeBasicLeaves = document.getElementById('auto-basic-toggle').checked;
    const basicAnnual = Number(document.getElementById('quota-annual').value) || 0;
    const basicComp = Number(document.getElementById('quota-comp').value) || 0;
    const basicExtraOff = Number(document.getElementById('quota-extra-off').value) || 0;
    const startEmpIndex = Number(document.getElementById('auto-rr-start').value);

    const opts = {
      mode: autoScheduleMode,
      startEmpIndex,
      includeBasicLeaves,
      basicAnnual,
      basicComp,
      basicExtraOff
    };
    const res = FS.autoSchedule(m, opts);
    const box = document.getElementById('auto-preview-result');
    const applyBtn = document.getElementById('btn-apply-auto');
    box.classList.remove('hidden');

    if (!res.ok) {
      autoPreviewResult = null;
      applyBtn.classList.add('hidden');
      box.innerHTML = `<div style="color:var(--coral-dark);font-weight:700;">⚠️ 無法自動排假（偵測到需求衝突）：</div><div style="margin-top:6px;white-space:pre-line;">${escapeHtml(res.error)}</div>`;
      return;
    }

    autoPreviewResult = { res, opts };
    applyBtn.classList.remove('hidden');

    const lines = res.validation.stats.map((st, idx) => {
      const extraTxt = res.placedExtra[idx].length ? `（自動補排：${res.placedExtra[idx].join('、')}）` : '';
      return `<div style="margin-bottom:4px;">• <strong>${st.employee.name}</strong>：上班 ${st.work} 天｜補 ${st.comp}｜休 ${st.annual}｜公 ${st.official}｜多餘 <strong>${st.excessHours}h</strong>｜扣加班餘 <strong>${st.afterOvertime}h</strong> <span style="color:var(--text-secondary);font-size:12px;">${extraTxt}</span></div>`;
    }).join('');

    const warnHtml = res.validation.warnings.length
      ? `<div style="margin-top:8px;color:var(--amber-text);font-size:12px;">⚠️ 提醒：${res.validation.warnings.map((w) => w.message).join('；')}</div>`
      : `<div style="margin-top:8px;color:var(--green-text);font-weight:700;font-size:12px;">✅ 檢核通過：每日 ≥ 1 人上班、連上 ≤ 2 天、連休 ≥ 2 天！</div>`;

    const modeBadge = autoScheduleMode === 'random'
      ? `🎲 亂數填空（抽籤碼 #${String(res.seed).slice(-4)}）`
      : `🔄 ${res.modeLabel}`;

    box.innerHTML = `
      <div style="font-weight:800;margin-bottom:6px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
        <span>${escapeHtml(modeBadge)}</span>
        <span style="color:var(--primary);font-size:12.5px;">預計異動 ${res.diffCount} 格</span>
      </div>
      ${lines}
      ${warnHtml}
    `;
  }

  async function applyAutoSchedule() {
    if (!autoPreviewResult) return;
    const { res, opts } = autoPreviewResult;
    const m = getMonthData(currentYm);
    for (let d = 0; d < m.daysInMonth; d++) m.days[d].shifts = [...res.shiftsMatrix[d]];

    const quotaDesc = opts.includeBasicLeaves
      ? `含基本假別（休×${opts.basicAnnual}、補×${opts.basicComp}、○×${opts.basicExtraOff}）`
      : '純 2休2上＋組員需求';
    const modeDesc = `${res.modeLabel}｜${quotaDesc}`;
    const statSummary = res.validation.stats.map((s) => `${s.employee.name}:${s.work}天`).join(' / ');

    addLocalEditLog(currentYm, currentUser.name, '執行自動排假', `全月(1~${m.daysInMonth}日)`, '全體(3人)', `異動 ${res.diffCount} 格`, statSummary, modeDesc);
    (store.requestLogs || []).forEach((r) => {
      if (r.ym === currentYm && r.status === '待排班') r.status = '已排入';
    });

    saveLocalStore();
    closeModal('modal-auto');
    renderAll();

    if (apiUrl) {
      try {
        showToast('正在將自動排假結果寫入 Google 試算表...');
        await apiCall({
          action: 'saveSchedule', ym: currentYm, shiftsMatrix: res.shiftsMatrix,
          actionType: '執行自動排假', note: `${modeDesc}｜${statSummary}`, operator: currentUser.name
        });
        showToast('✅ 自動排假已套用並同步至 Google 試算表！');
      } catch (err) {
        showToast('⚠️ 本地已套用，試算表同步失敗：' + err.message);
      }
    } else {
      showToast(`✅ 已套用「${res.modeLabel}」並寫入編輯歷程！`);
    }
  }

  // ==================== Google 試算表連動設定 ====================
  async function saveApiUrl() {
    const url = document.getElementById('api-url-input').value.trim();
    if (!url || !url.startsWith('https://script.google.com/')) {
      showToast('⚠️ 請貼上正確的 Google Apps Script 網址（https://script.google.com/macros/s/.../exec）');
      return;
    }
    const btn = document.getElementById('btn-save-api-url');
    btn.disabled = true;
    btn.textContent = '連線測試中...';
    try {
      const info = await apiPing(url);
      apiUrl = url;
      localStorage.setItem(API_URL_KEY, url);
      updateSyncIndicators();
      showToast(`✅ 成功連線試算表：${info.spreadsheetName}`);
      closeModal('modal-sync');
      if (currentUser) await syncMonthFromCloud(currentYm);
    } catch (err) {
      showToast('❌ 連線失敗：' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '儲存並測試連線';
    }
  }

  function copyShareLink() {
    const url = document.getElementById('api-url-input').value.trim() || apiUrl;
    if (!url) { showToast('請先填入 Apps Script 網址再產生組員連結'); return; }
    const base = window.location.origin + window.location.pathname;
    const shareUrl = `${base}?api=${encodeURIComponent(url)}`;
    navigator.clipboard.writeText(shareUrl).then(() => {
      showToast('📋 已複製組員專用連結！傳到 LINE 群組點開即可自動連線');
    }).catch(() => prompt('請複製下方組員專用連結：', shareUrl));
  }

  async function copyGasCode() {
    try {
      const res = await fetch('./apps-script/Code.gs');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const code = await res.text();
      await navigator.clipboard.writeText(code);
      showToast('📋 已複製完整 Code.gs 程式碼，請貼到 Google 試算表 Apps Script！');
    } catch (err) {
      showToast('請開啟專案內 apps-script/Code.gs 檔案複製程式碼');
    }
  }

  // ==================== 當月份值班、休假行事曆匯出引擎 ====================
  function triggerFileDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 200);
  }

  function getScopedSummaries(expData, scope) {
    if (scope === 'all') return expData.employeeSummaries;
    const idx = Number(scope);
    return expData.employeeSummaries.filter((s) => s.empIndex === idx);
  }

  function getExportScopeLabel(expData, scope) {
    if (scope === 'all') return '全組 3 人總表';
    const found = expData.employeeSummaries[Number(scope)];
    return found ? `${found.employee.name} 個人版` : '全組 3 人總表';
  }

  function buildExportSheetHtml(expData, scope) {
    const scopedSummaries = getScopedSummaries(expData, scope);
    const scopeLabel = getExportScopeLabel(expData, scope);
    const val = expData.validation;
    const auditText = val.errors.length > 0
      ? `⚠️ 排班異常 ${val.errors.length} 項`
      : (val.warnings.length > 0 ? `每日皆 ≥1 人上班（提醒 ${val.warnings.length} 項）` : '✓ 全月排班稽核通過（每日 ≥1 人上班）');

    const calHeaderCells = FS.WEEKDAYS.map((w, idx) => {
      const cls = (idx === 0 || idx === 6) ? ' class="is-wknd"' : '';
      return `<th${cls}>週${w}</th>`;
    }).join('');

    const calBodyRows = expData.calendarWeeks.map((week) => {
      const tds = week.map((cell) => {
        if (!cell) return '<td class="is-empty"></td>';
        const tdClasses = [];
        if (cell.isWeekend) tdClasses.push('is-wknd');
        if (cell.staffCount === 0) tdClasses.push('is-zero');

        const entries = scope === 'all'
          ? cell.entries
          : cell.entries.filter((e) => e.empIndex === Number(scope));

        const entriesHtml = entries.map((e) => {
          const rightTag = e.kind === 'work'
            ? '上班 22h'
            : (e.kind === 'rot' ? '輪休' : `${e.label} ${e.hoursText}`);
          return `<div class="exp-entry ${e.kind}"><span>${escapeHtml(e.name)}</span><span class="tabular">${rightTag}</span></div>`;
        }).join('');

        return `
          <td${tdClasses.length ? ` class="${tdClasses.join(' ')}"` : ''}>
            <div class="exp-day-head">
              <span class="exp-day-num tabular">${cell.day}</span>
              ${cell.note ? `<span class="exp-day-note" title="${escapeHtml(cell.note)}">${escapeHtml(cell.note)}</span>` : ''}
              ${scope === 'all' ? `<span class="exp-day-staff tabular${cell.staffCount === 0 ? ' zero' : ''}">${cell.staffCount}人上</span>` : ''}
            </div>
            <div class="exp-entry-list">${entriesHtml}</div>
          </td>
        `;
      }).join('');
      return `<tr>${tds}</tr>`;
    }).join('');

    const statsRowsHtml = scopedSummaries.map((item) => {
      const s = item.stats;
      const exSign = s.excessHours >= 0 ? '+' : '';
      const otSign = s.afterOvertime >= 0 ? '+' : '';
      const remSign = s.remainingAfter12 >= 0 ? '+' : '';
      const isDanger = s.remainingAfter12 < -12;
      return `
        <tr>
          <td class="emp-col">${escapeHtml(item.employee.name)} <span style="font-size:10.5px;color:#64748B;font-weight:600;">${escapeHtml(item.employee.title)}</span></td>
          <td class="hl-work tabular">${s.work}天 / ${s.workH}h</td>
          <td class="tabular">${s.rot}天</td>
          <td class="hl-comp tabular">${s.comp}天 / +${s.compH}h</td>
          <td class="tabular">${s.annual}天 / +${s.annualH}h</td>
          <td class="tabular">${s.official}天 / +${s.officialH}h</td>
          <td class="tabular">${s.totalHours}h</td>
          <td class="tabular">${s.adminHours}h</td>
          <td class="hl-excess tabular">${exSign}${s.excessHours}h</td>
          <td class="tabular">${s.maxOvertime}h</td>
          <td class="tabular">${otSign}${s.afterOvertime}h</td>
          <td class="hl-rem tabular${isDanger ? ' danger' : ''}">${remSign}${s.remainingAfter12}h</td>
        </tr>
      `;
    }).join('');

    const empDetailCardsHtml = scopedSummaries.map((item) => {
      const s = item.stats;
      const workLine = `總計 ${item.workDays.length} 天 ${FS.formatDateBracket(item.workDays)}`;
      const compLine = `總計 ${item.compDays.length} 天 ${FS.formatDateBracket(item.compDays)}`;
      const annualLine = `總計 ${item.annualDays.length} 天 ${FS.formatDateBracket(item.annualDays)}`;
      const officialLine = `總計 ${item.officialDays.length} 天 ${FS.formatDateBracket(item.officialDays)}`;

      return `
        <div class="exp-emp-card">
          <div class="exp-emp-card-head">
            <span class="exp-emp-card-name">${escapeHtml(item.employee.name)}（${escapeHtml(item.employee.title)}）</span>
            <span class="exp-emp-card-summary tabular">總 ${s.totalHours}h ｜ 多餘 ${s.excessHours >= 0 ? '+' : ''}${s.excessHours}h ｜ 餘 ${s.remainingAfter12 >= 0 ? '+' : ''}${s.remainingAfter12}h</span>
          </div>
          <div class="exp-date-row">
            <span class="exp-date-tag work tabular">🔥 上班</span>
            <span class="${item.workDays.length ? 'exp-date-list' : 'exp-date-empty'} tabular">${escapeHtml(workLine)}</span>
          </div>
          <div class="exp-date-row">
            <span class="exp-date-tag comp tabular">🟡 補休</span>
            <span class="${item.compDays.length ? 'exp-date-list' : 'exp-date-empty'} tabular">${escapeHtml(compLine)}</span>
          </div>
          <div class="exp-date-row">
            <span class="exp-date-tag annual tabular">🟢 特休</span>
            <span class="${item.annualDays.length ? 'exp-date-list' : 'exp-date-empty'} tabular">${escapeHtml(annualLine)}</span>
          </div>
          ${item.officialDays.length ? `
            <div class="exp-date-row">
              <span class="exp-date-tag other tabular">🔵 公假</span>
              <span class="exp-date-list tabular">${escapeHtml(officialLine)}</span>
            </div>
          ` : ''}
        </div>
      `;
    }).join('');

    return `
      <div class="exp-sheet-header">
        <div>
          <h2 class="exp-sheet-title">🚒 火調三劍客｜${escapeHtml(expData.ymLabel)} 值班與休假行事曆</h2>
          <div class="exp-sheet-meta tabular">
            範圍：${escapeHtml(scopeLabel)} ｜ 政府公告行政上班時數：${expData.adminHours} 小時 ｜ ${escapeHtml(auditText)} ｜ 產出時間：${nowStr().slice(0, 16)}
          </div>
        </div>
        <div class="exp-legend">
          <span class="exp-legend-pill work">🔥 上班 22h</span>
          <span class="exp-legend-pill comp">補 補休 +12h</span>
          <span class="exp-legend-pill annual">休 特休 +8h</span>
          <span class="exp-legend-pill official">公 公假 +8h</span>
          <span class="exp-legend-pill rot">○ 輪休 0h</span>
        </div>
      </div>

      <table class="exp-cal-table">
        <thead><tr>${calHeaderCells}</tr></thead>
        <tbody>${calBodyRows}</tbody>
      </table>

      <h3 class="exp-section-title">當月份每人時數統計、上班日與補休日明細</h3>
      <table class="exp-stats-table">
        <thead>
          <tr>
            <th>組員</th>
            <th>上班 (22h)</th>
            <th>輪休 (0h)</th>
            <th>補休 (+12h)</th>
            <th>特休 (+8h)</th>
            <th>公假 (+8h)</th>
            <th>總計時數</th>
            <th>行政時數</th>
            <th>多餘時數</th>
            <th>加班上限</th>
            <th>扣加班結餘</th>
            <th>剩餘(已扣12)</th>
          </tr>
        </thead>
        <tbody>${statsRowsHtml}</tbody>
      </table>

      <div class="exp-emp-detail-grid" style="${scopedSummaries.length === 1 ? 'grid-template-columns:1fr;' : ''}">
        ${empDetailCardsHtml}
      </div>
    `;
  }

  function renderExportModalPreview() {
    const m = getMonthData(currentYm);
    const expData = FS.buildMonthlyExportData(m);
    document.getElementById('export-modal-title').textContent = `📅 匯出 ${expData.ymLabel} 值班與休假行事曆`;

    // 同步範圍按鈕顯示目前員工姓名
    document.querySelectorAll('#export-scope-group .seg-btn').forEach((btn) => {
      const sc = btn.dataset.scope;
      if (sc !== 'all' && m.employees[Number(sc)]) {
        btn.textContent = m.employees[Number(sc)].name;
      }
      btn.classList.toggle('active', sc === exportScope);
    });

    document.getElementById('export-preview-sheet').innerHTML = buildExportSheetHtml(expData, exportScope);
  }

  function openExportModal() {
    renderExportModalPreview();
    openModal('modal-export');
  }

  function getExportFileSuffix(expData, scope) {
    if (scope === 'all') return '';
    const emp = expData.employeeSummaries[Number(scope)];
    return emp ? `_${emp.employee.name}` : '';
  }

  // Canvas 輔助：繪製圓角矩形與中文自動換行
  function drawRoundRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function wrapCanvasText(ctx, text, maxWidth) {
    const str = String(text || '');
    if (!str) return [''];
    const lines = [];
    let current = '';
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === '\n') {
        lines.push(current);
        current = '';
        continue;
      }
      const next = current + ch;
      if (ctx.measureText(next).width > maxWidth && current) {
        lines.push(current);
        current = ch;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  // 匯出 1：高解析度 PNG 行事曆圖檔（純原生 Canvas 繪製，零外部套件相依）
  function exportCalendarPng() {
    const m = getMonthData(currentYm);
    const expData = FS.buildMonthlyExportData(m);
    const scopedSummaries = getScopedSummaries(expData, exportScope);
    const scopeLabel = getExportScopeLabel(expData, exportScope);
    const fontFamily = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';

    const W = 1600;
    const PAD = 34;
    const innerW = W - PAD * 2;
    const colW = innerW / 7;
    const weeksCount = expData.calendarWeeks.length;
    const headerH = 88;
    const calDowH = 38;
    const cellH = exportScope === 'all' ? 116 : 92;
    const calTotalH = calDowH + weeksCount * cellH;
    const statsTitleH = 36;
    const statsTableH = 34 + scopedSummaries.length * 36;

    // 預先量測每人上班日／補休日折行高度
    const measureCanvas = document.createElement('canvas');
    const mCtx = measureCanvas.getContext('2d');
    mCtx.font = `600 14px ${fontFamily}`;

    const detailCols = scopedSummaries.length === 1 ? 1 : 3;
    const detailGap = 14;
    const cardW = (innerW - detailGap * (detailCols - 1)) / detailCols;
    const cardTextMaxW = cardW - 36;

    const preparedCards = scopedSummaries.map((item) => {
      const workStr = `上班 : 總計 ${item.workDays.length} 天 ${FS.formatDateBracket(item.workDays)}`;
      const compStr = `補休 : 總計 ${item.compDays.length} 天 ${FS.formatDateBracket(item.compDays)}`;
      const annualStr = `特休 : 總計 ${item.annualDays.length} 天 ${FS.formatDateBracket(item.annualDays)}`;
      const officialStr = item.officialDays.length
        ? `公假 : 總計 ${item.officialDays.length} 天 ${FS.formatDateBracket(item.officialDays)}`
        : '';

      const workLines = wrapCanvasText(mCtx, workStr, cardTextMaxW);
      const compLines = wrapCanvasText(mCtx, compStr, cardTextMaxW);
      const annualLines = wrapCanvasText(mCtx, annualStr, cardTextMaxW);
      const officialLines = officialStr ? wrapCanvasText(mCtx, officialStr, cardTextMaxW) : [];

      const h = 48
        + (workLines.length * 22 + 8)
        + (compLines.length * 22 + 8)
        + (annualLines.length * 22 + 8)
        + (officialLines.length ? (officialLines.length * 22 + 8) : 0)
        + 18;
      return { item, workLines, compLines, annualLines, officialLines, height: h };
    });

    const maxCardH = Math.max(...preparedCards.map((c) => c.height), 146);
    const totalH = PAD + headerH + calTotalH + 24 + statsTitleH + statsTableH + 18 + maxCardH + 40;

    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = W * scale;
    canvas.height = totalH * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    // 整體白底
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, totalH);

    // 標題列
    let y = PAD;
    ctx.fillStyle = '#0F172A';
    ctx.font = `800 26px ${fontFamily}`;
    ctx.textBaseline = 'top';
    ctx.fillText(`火調三劍客｜${expData.ymLabel} 值班與休假行事曆`, PAD, y);

    const val = expData.validation;
    const auditTxt = val.errors.length > 0
      ? `排班異常 ${val.errors.length} 項`
      : (val.warnings.length > 0 ? `每日 ≥1 人上班（提醒 ${val.warnings.length} 項）` : '全月稽核通過（每日 ≥1 人上班）');
    ctx.fillStyle = '#52657A';
    ctx.font = `600 14px ${fontFamily}`;
    ctx.fillText(`範圍：${scopeLabel} ｜ 行政上班時數：${expData.adminHours} 小時 ｜ ${auditTxt} ｜ 匯出時間：${nowStr().slice(0, 16)}`, PAD, y + 36);

    // 右上圖例
    const legends = [
      { txt: '上班 22h', bg: '#FEE2E2', bd: '#FCA5A5', fg: '#B91C1C' },
      { txt: '補休 +12h', bg: '#FEF3C7', bd: '#FCD34D', fg: '#92400E' },
      { txt: '特休 +8h', bg: '#CCFBF1', bd: '#5EEAD4', fg: '#0F766E' },
      { txt: '公假 +8h', bg: '#E0F2FE', bd: '#7DD3FC', fg: '#0369A1' },
      { txt: '輪休 0h', bg: '#F1F5F9', bd: '#CBD5E1', fg: '#64748B' }
    ];
    ctx.font = `700 12px ${fontFamily}`;
    let lx = W - PAD;
    for (let i = legends.length - 1; i >= 0; i--) {
      const lg = legends[i];
      const tw = ctx.measureText(lg.txt).width + 20;
      lx -= tw;
      drawRoundRect(ctx, lx, y + 4, tw, 24, 12);
      ctx.fillStyle = lg.bg;
      ctx.fill();
      ctx.strokeStyle = lg.bd;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = lg.fg;
      ctx.textAlign = 'center';
      ctx.fillText(lg.txt, lx + tw / 2, y + 10);
      lx -= 8;
    }
    ctx.textAlign = 'left';

    // 主分隔藍線
    y += 68;
    ctx.fillStyle = '#159BD5';
    ctx.fillRect(PAD, y, innerW, 3);
    y += 17;

    // 繪製月曆星期表頭
    const badgePalette = {
      work: { bg: '#DC2626', bar: '#991B1B', fg: '#FFFFFF' },
      comp: { bg: '#FEF3C7', bar: '#F59E0B', fg: '#92400E' },
      annual: { bg: '#CCFBF1', bar: '#14B8A6', fg: '#0F766E' },
      official: { bg: '#E0F2FE', bar: '#0284C7', fg: '#0369A1' },
      rot: { bg: '#F1F5F9', bar: '#CBD5E1', fg: '#64748B' }
    };

    FS.WEEKDAYS.forEach((w, col) => {
      const cx = PAD + col * colW;
      const isWknd = col === 0 || col === 6;
      ctx.fillStyle = isWknd ? '#FFF1F2' : '#EEF6FB';
      ctx.fillRect(cx, y, colW, calDowH);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.strokeRect(cx, y, colW, calDowH);
      ctx.fillStyle = isWknd ? '#BE123C' : '#1E3A5F';
      ctx.font = `800 15px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.fillText(`週${w}`, cx + colW / 2, y + 11);
    });
    ctx.textAlign = 'left';
    y += calDowH;

    // 繪製月曆每一週
    expData.calendarWeeks.forEach((week) => {
      week.forEach((cell, col) => {
        const cx = PAD + col * colW;
        if (!cell) {
          ctx.fillStyle = '#F8FAFC';
          ctx.fillRect(cx, y, colW, cellH);
          ctx.strokeStyle = '#CBD5E1';
          ctx.strokeRect(cx, y, colW, cellH);
          return;
        }
        ctx.fillStyle = cell.staffCount === 0 ? '#FFF1F2' : (cell.isWeekend ? '#FFFBFB' : '#FFFFFF');
        ctx.fillRect(cx, y, colW, cellH);
        ctx.strokeStyle = cell.staffCount === 0 ? '#EF4444' : '#CBD5E1';
        ctx.lineWidth = cell.staffCount === 0 ? 1.5 : 1;
        ctx.strokeRect(cx, y, colW, cellH);

        // 日期數字
        ctx.fillStyle = cell.isWeekend ? '#DC2626' : '#0F172A';
        ctx.font = `800 15px ${fontFamily}`;
        ctx.fillText(String(cell.day), cx + 8, y + 7);

        // 國定假日/備註標籤
        if (cell.note) {
          ctx.font = `700 11px ${fontFamily}`;
          const noteTxt = cell.note.length > 6 ? cell.note.slice(0, 6) + '…' : cell.note;
          const nw = Math.min(ctx.measureText(noteTxt).width + 10, colW - 82);
          drawRoundRect(ctx, cx + 32, y + 6, nw, 18, 4);
          ctx.fillStyle = '#E0F2FE';
          ctx.fill();
          ctx.fillStyle = '#0369A1';
          ctx.fillText(noteTxt, cx + 37, y + 9);
        }

        // 當日上班人數
        if (exportScope === 'all') {
          ctx.font = `700 11px ${fontFamily}`;
          ctx.fillStyle = cell.staffCount === 0 ? '#DC2626' : '#64748B';
          ctx.textAlign = 'right';
          ctx.fillText(`${cell.staffCount}人上`, cx + colW - 8, y + 9);
          ctx.textAlign = 'left';
        }

        // 班別條
        const entries = exportScope === 'all'
          ? cell.entries
          : cell.entries.filter((e) => e.empIndex === Number(exportScope));
        let ey = y + 29;
        const rowH = exportScope === 'all' ? 24 : 30;
        entries.forEach((e) => {
          const pal = badgePalette[e.kind] || badgePalette.rot;
          drawRoundRect(ctx, cx + 7, ey, colW - 14, rowH, 5);
          ctx.fillStyle = pal.bg;
          ctx.fill();
          ctx.fillStyle = pal.bar;
          ctx.fillRect(cx + 7, ey, 4, rowH);

          ctx.fillStyle = pal.fg;
          ctx.font = `${e.kind === 'rot' ? '600' : '800'} ${exportScope === 'all' ? 12.5 : 14}px ${fontFamily}`;
          ctx.fillText(e.name, cx + 16, ey + (rowH - 13) / 2);

          const rightTxt = e.kind === 'work' ? '上班 22h' : (e.kind === 'rot' ? '輪休' : `${e.label} ${e.hoursText}`);
          ctx.textAlign = 'right';
          ctx.fillText(rightTxt, cx + colW - 13, ey + (rowH - 13) / 2);
          ctx.textAlign = 'left';
          ey += rowH + 4;
        });
      });
      y += cellH;
    });

    // 時數統計區塊標題
    y += 24;
    ctx.fillStyle = '#159BD5';
    ctx.fillRect(PAD, y + 2, 5, 18);
    ctx.fillStyle = '#0F172A';
    ctx.font = `800 18px ${fontFamily}`;
    ctx.fillText('當月份每人時數統計、上班日與補休日明細', PAD + 14, y);
    y += statsTitleH;

    // 繪製時數統計表
    const statCols = [
      { label: '組員', w: 150, align: 'left' },
      { label: '上班 (22h)', w: 145 },
      { label: '輪休 (0h)', w: 96 },
      { label: '補休 (+12h)', w: 145 },
      { label: '特休 (+8h)', w: 135 },
      { label: '公假 (+8h)', w: 135 },
      { label: '總計時數', w: 112 },
      { label: '行政時數', w: 112 },
      { label: '多餘時數', w: 120 },
      { label: '加班上限', w: 112 },
      { label: '扣加班結餘', w: 130 },
      { label: '剩餘(已扣12)', w: 140 }
    ];

    let sx = PAD;
    statCols.forEach((c) => {
      ctx.fillStyle = '#F1F5F9';
      ctx.fillRect(sx, y, c.w, 34);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.strokeRect(sx, y, c.w, 34);
      ctx.fillStyle = '#334155';
      ctx.font = `800 13px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.fillText(c.label, sx + c.w / 2, y + 10);
      sx += c.w;
    });
    y += 34;

    scopedSummaries.forEach((item) => {
      const s = item.stats;
      const exSign = s.excessHours >= 0 ? '+' : '';
      const otSign = s.afterOvertime >= 0 ? '+' : '';
      const remSign = s.remainingAfter12 >= 0 ? '+' : '';
      const isDanger = s.remainingAfter12 < -12;

      const vals = [
        { t: `${item.employee.name} (${item.employee.title})`, bg: '#FFFFFF', fg: '#0F172A' },
        { t: `${s.work}天 / ${s.workH}h`, bg: '#FFF5F5', fg: '#B91C1C' },
        { t: `${s.rot}天`, bg: '#FFFFFF', fg: '#475569' },
        { t: `${s.comp}天 / +${s.compH}h`, bg: '#FFFBEB', fg: '#92400E' },
        { t: `${s.annual}天 / +${s.annualH}h`, bg: '#FFFFFF', fg: '#0F766E' },
        { t: `${s.official}天 / +${s.officialH}h`, bg: '#FFFFFF', fg: '#0369A1' },
        { t: `${s.totalHours}h`, bg: '#FFFFFF', fg: '#0F172A' },
        { t: `${s.adminHours}h`, bg: '#FFFFFF', fg: '#475569' },
        { t: `${exSign}${s.excessHours}h`, bg: '#F0F9FF', fg: '#0369A1' },
        { t: `${s.maxOvertime}h`, bg: '#FFFFFF', fg: '#475569' },
        { t: `${otSign}${s.afterOvertime}h`, bg: '#FFFFFF', fg: '#0F172A' },
        { t: `${remSign}${s.remainingAfter12}h`, bg: isDanger ? '#FEE2E2' : '#ECFDF5', fg: isDanger ? '#B91C1C' : '#0F766E' }
      ];

      sx = PAD;
      statCols.forEach((c, ci) => {
        const cellV = vals[ci];
        ctx.fillStyle = cellV.bg;
        ctx.fillRect(sx, y, c.w, 36);
        ctx.strokeStyle = '#CBD5E1';
        ctx.strokeRect(sx, y, c.w, 36);
        ctx.fillStyle = cellV.fg;
        ctx.font = `${ci === 0 ? '800' : '700'} 13.5px ${fontFamily}`;
        if (c.align === 'left') {
          ctx.textAlign = 'left';
          ctx.fillText(cellV.t, sx + 10, y + 11);
        } else {
          ctx.textAlign = 'center';
          ctx.fillText(cellV.t, sx + c.w / 2, y + 11);
        }
        sx += c.w;
      });
      y += 36;
    });
    ctx.textAlign = 'left';

    // 繪製每人上班日、補休日、特休日明細卡（總計 X 天 [1/12、1/24] 格式）
    y += 18;
    preparedCards.forEach((card, idx) => {
      const cx = PAD + idx * (cardW + detailGap);
      drawRoundRect(ctx, cx, y, cardW, maxCardH, 10);
      ctx.fillStyle = '#FAFBFD';
      ctx.fill();
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.stroke();

      const item = card.item;
      const s = item.stats;
      ctx.fillStyle = '#0F172A';
      ctx.font = `800 15px ${fontFamily}`;
      ctx.fillText(`${item.employee.name}（${item.employee.title}）`, cx + 14, y + 12);

      ctx.fillStyle = '#475569';
      ctx.font = `700 12.5px ${fontFamily}`;
      ctx.textAlign = 'right';
      ctx.fillText(`總 ${s.totalHours}h ｜ 多餘 ${s.excessHours >= 0 ? '+' : ''}${s.excessHours}h`, cx + cardW - 14, y + 14);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(cx + 14, y + 36, cardW - 28, 1);

      let cy = y + 48;
      const drawSummaryBlock = (linesArr, accentColor, hasData) => {
        ctx.fillStyle = accentColor;
        ctx.fillRect(cx + 14, cy + 2, 4, Math.max(16, linesArr.length * 22 - 4));
        ctx.fillStyle = hasData ? '#1E293B' : '#94A3B8';
        ctx.font = `${hasData ? '700' : '500'} 13.5px ${fontFamily}`;
        linesArr.forEach((ln) => {
          ctx.fillText(ln, cx + 24, cy);
          cy += 22;
        });
        cy += 8;
      };

      drawSummaryBlock(card.workLines, '#DC2626', item.workDays.length > 0);
      drawSummaryBlock(card.compLines, '#F59E0B', item.compDays.length > 0);
      drawSummaryBlock(card.annualLines, '#14B8A6', item.annualDays.length > 0);
      if (card.officialLines.length) {
        drawSummaryBlock(card.officialLines, '#0284C7', true);
      }
    });

    const filename = `${expData.ym}_火調三劍客_值班休假行事曆${getExportFileSuffix(expData, exportScope)}.png`;
    canvas.toBlob((blob) => {
      if (!blob) {
        showToast('⚠️ 圖片產生失敗，請改用「列印 / 另存 PDF」');
        return;
      }
      triggerFileDownload(blob, filename);
      showToast(`🖼️ 已下載行事曆圖片：${filename}`);
    }, 'image/png');
  }

  // 匯出 2：列印 / 另存 PDF（乾淨 A4 橫式排版）
  function exportCalendarPrint() {
    const m = getMonthData(currentYm);
    const expData = FS.buildMonthlyExportData(m);
    const printRoot = document.getElementById('print-root');
    printRoot.innerHTML = `<div class="export-sheet">${buildExportSheetHtml(expData, exportScope)}</div>`;
    window.print();
  }

  // 匯出 3：標準行事曆檔 (.ics)，支援匯入 Google 日曆與 Apple iPhone 行事曆
  function escapeIcsText(str) {
    return String(str || '')
      .replace(/\\/g, '\\\\')
      .replace(/\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');
  }

  function formatIcsDate(year, month, day) {
    return `${year}${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}`;
  }

  function exportCalendarIcs() {
    const m = getMonthData(currentYm);
    const expData = FS.buildMonthlyExportData(m);
    const scopedSummaries = getScopedSummaries(expData, exportScope);
    const pad2 = (n) => String(n).padStart(2, '0');
    const now = new Date();
    const dtStamp = `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(now.getUTCDate())}T${pad2(now.getUTCHours())}${pad2(now.getUTCMinutes())}${pad2(now.getUTCSeconds())}Z`;

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Fire Duty Scheduler//TW',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escapeIcsText(`火調三劍客 ${expData.ymLabel} 值班與休假行事曆`)}`,
      'X-WR-TIMEZONE:Asia/Taipei'
    ];

    // 月份總覽事件（放在每月 1 日，詳列每人時數統計、上班日、補休日、特休日）
    const summaryDesc = scopedSummaries.map((item) => {
      const s = item.stats;
      const empLines = [
        `【${item.employee.name}】總${s.totalHours}h / 多餘${s.excessHours >= 0 ? '+' : ''}${s.excessHours}h / 扣加班餘${s.afterOvertime >= 0 ? '+' : ''}${s.afterOvertime}h / 剩餘(扣12)${s.remainingAfter12 >= 0 ? '+' : ''}${s.remainingAfter12}h`,
        `上班 : 總計 ${item.workDays.length} 天 ${FS.formatDateBracket(item.workDays)}`,
        `特休 : 總計 ${item.annualDays.length} 天 ${FS.formatDateBracket(item.annualDays)} ｜ 補休 : 總計 ${item.compDays.length} 天 ${FS.formatDateBracket(item.compDays)}`
      ];
      if (item.officialDays.length) {
        empLines.push(`公假 : 總計 ${item.officialDays.length} 天 ${FS.formatDateBracket(item.officialDays)}`);
      }
      return empLines.join('\n');
    }).join('\n\n');

    const firstStart = formatIcsDate(expData.year, expData.month, 1);
    const firstNext = new Date(expData.year, expData.month - 1, 2);
    const firstEnd = formatIcsDate(firstNext.getFullYear(), firstNext.getMonth() + 1, firstNext.getDate());
    lines.push(
      'BEGIN:VEVENT',
      `UID:fire-duty-summary-${expData.ym}-${exportScope}@fire-duty-scheduler`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;VALUE=DATE:${firstStart}`,
      `DTEND;VALUE=DATE:${firstEnd}`,
      `SUMMARY:${escapeIcsText(`📊 火調三劍客 ${expData.ymLabel} 時數統計與上班/補休日總覽`)}`,
      `DESCRIPTION:${escapeIcsText(`政府公告行政上班時數：${expData.adminHours}小時\n\n${summaryDesc}`)}`,
      'END:VEVENT'
    );

    // 每日值班與休假事件
    m.days.forEach((dayObj) => {
      const startStr = formatIcsDate(expData.year, expData.month, dayObj.day);
      const nextDt = new Date(expData.year, expData.month - 1, dayObj.day + 1);
      const endStr = formatIcsDate(nextDt.getFullYear(), nextDt.getMonth() + 1, nextDt.getDate());

      if (exportScope === 'all') {
        const workNames = [];
        const leaveParts = [];
        const descLines = [];
        m.employees.forEach((emp, eIdx) => {
          const cls = FS.classifyShift(dayObj.shifts[eIdx]);
          descLines.push(`${emp.name}：${cls.label} (${cls.hoursText})`);
          if (cls.kind === 'work') workNames.push(emp.name);
          else if (cls.kind !== 'rot') leaveParts.push(`${cls.symbol}:${emp.name}`);
        });
        const titleParts = [`🚒 值班：${workNames.length ? workNames.join('、') : '⚠️無人'}`];
        if (leaveParts.length) titleParts.push(leaveParts.join(' '));
        if (dayObj.note) titleParts.push(`(${dayObj.note})`);

        lines.push(
          'BEGIN:VEVENT',
          `UID:fire-duty-${expData.ym}-${pad2(dayObj.day)}-all@fire-duty-scheduler`,
          `DTSTAMP:${dtStamp}`,
          `DTSTART;VALUE=DATE:${startStr}`,
          `DTEND;VALUE=DATE:${endStr}`,
          `SUMMARY:${escapeIcsText(titleParts.join('｜'))}`,
          `DESCRIPTION:${escapeIcsText(`${expData.ymLabel} ${dayObj.day}日(週${dayObj.weekday})${dayObj.note ? `｜備註：${dayObj.note}` : ''}\n${descLines.join('\n')}`)}`,
          'END:VEVENT'
        );
      } else {
        const eIdx = Number(exportScope);
        const emp = m.employees[eIdx];
        const cls = FS.classifyShift(dayObj.shifts[eIdx]);
        const icon = cls.kind === 'work' ? '🚒' : (cls.kind === 'comp' ? '🟡' : (cls.kind === 'annual' ? '🟢' : (cls.kind === 'official' ? '🔵' : '⚪')));
        const title = `${icon} ${emp.name}：${cls.label} (${cls.hoursText})${dayObj.note ? ` · ${dayObj.note}` : ''}`;

        lines.push(
          'BEGIN:VEVENT',
          `UID:fire-duty-${expData.ym}-${pad2(dayObj.day)}-emp${eIdx}@fire-duty-scheduler`,
          `DTSTAMP:${dtStamp}`,
          `DTSTART;VALUE=DATE:${startStr}`,
          `DTEND;VALUE=DATE:${endStr}`,
          `SUMMARY:${escapeIcsText(title)}`,
          `DESCRIPTION:${escapeIcsText(`火調三劍客 ${expData.ymLabel} ${dayObj.day}日(週${dayObj.weekday})\n組員：${emp.name}\n班別：${cls.label} (${cls.hoursText})${dayObj.note ? `\n備註：${dayObj.note}` : ''}`)}`,
          'END:VEVENT'
        );
      }
    });

    lines.push('END:VCALENDAR');
    const filename = `${expData.ym}_火調三劍客_值班休假行事曆${getExportFileSuffix(expData, exportScope)}.ics`;
    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    triggerFileDownload(blob, filename);
    showToast(`📆 已匯出日曆檔（可匯入 Google / iPhone 日曆）：${filename}`);
  }

  // 匯出 4：Excel 相容 CSV 報表（UTF-8 BOM 防亂碼，含每人時數統計、上班日、補休日、特休日＋全月明細）
  function csvCell(val) {
    const s = String(val === undefined || val === null ? '' : val);
    return `"${s.replace(/"/g, '""')}"`;
  }

  function exportCalendarCsv() {
    const m = getMonthData(currentYm);
    const expData = FS.buildMonthlyExportData(m);
    const scopedSummaries = getScopedSummaries(expData, exportScope);
    const rows = [];

    rows.push([`火調三劍客 ${expData.ymLabel} 值班、休假行事曆與工時統計`, `範圍：${getExportScopeLabel(expData, exportScope)}`, `政府公告行政上班時數：${expData.adminHours}小時`, `匯出時間：${nowStr()}`]);
    rows.push([]);
    rows.push(['【一、當月份每人時數統計、上班日、補休日與特休日】']);
    rows.push([
      '組員', '職稱', '上班天數', '上班時數(h)', '輪休天數',
      '補休天數', '補休時數(h)', '特休天數', '特休時數(h)', '公假天數', '公假時數(h)',
      '總計時數(h)', '行政時數(h)', '多餘時數(h)', '可報加班上限(h)', '扣加班後結餘(h)', '剩餘時數已扣12(h)',
      '上班日清單', '補休日清單', '特休日清單', '公假日清單'
    ]);

    scopedSummaries.forEach((item) => {
      const s = item.stats;
      rows.push([
        item.employee.name, item.employee.title, s.work, s.workH, s.rot,
        s.comp, s.compH, s.annual, s.annualH, s.official, s.officialH,
        s.totalHours, s.adminHours, s.excessHours, s.maxOvertime, s.afterOvertime, s.remainingAfter12,
        `總計 ${item.workDays.length} 天 ${FS.formatDateBracket(item.workDays)}`,
        `總計 ${item.compDays.length} 天 ${FS.formatDateBracket(item.compDays)}`,
        `總計 ${item.annualDays.length} 天 ${FS.formatDateBracket(item.annualDays)}`,
        `總計 ${item.officialDays.length} 天 ${FS.formatDateBracket(item.officialDays)}`
      ]);
    });

    rows.push([]);
    rows.push(['【二、當月份每日值班與休假行事曆明細】']);
    if (exportScope === 'all') {
      rows.push(['日期', '星期', m.employees[0].name, m.employees[1].name, m.employees[2].name, '當日上班人數', '備註']);
      m.days.forEach((d) => {
        const c0 = FS.classifyShift(d.shifts[0]).label;
        const c1 = FS.classifyShift(d.shifts[1]).label;
        const c2 = FS.classifyShift(d.shifts[2]).label;
        const cnt = d.shifts.filter((x) => !(x || '').trim()).length;
        rows.push([`${expData.year}/${String(expData.month).padStart(2, '0')}/${String(d.day).padStart(2, '0')}`, `週${d.weekday}`, c0, c1, c2, cnt, d.note || '']);
      });
    } else {
      const eIdx = Number(exportScope);
      rows.push(['日期', '星期', `${m.employees[eIdx].name} 班別`, '計入時數(h)', '備註']);
      m.days.forEach((d) => {
        const cls = FS.classifyShift(d.shifts[eIdx]);
        rows.push([`${expData.year}/${String(expData.month).padStart(2, '0')}/${String(d.day).padStart(2, '0')}`, `週${d.weekday}`, cls.label, cls.hoursText, d.note || '']);
      });
    }

    const csvText = '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
    const filename = `${expData.ym}_火調三劍客_值班休假行事曆與統計${getExportFileSuffix(expData, exportScope)}.csv`;
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
    triggerFileDownload(blob, filename);
    showToast(`📊 已匯出 Excel CSV 報表：${filename}`);
  }

  // 匯出 5：複製 LINE 群組文字摘要
  function exportCalendarCopyText() {
    const m = getMonthData(currentYm);
    const expData = FS.buildMonthlyExportData(m);
    const scopedSummaries = getScopedSummaries(expData, exportScope);
    const lines = [
      `🚒 火調三劍客｜${expData.ymLabel} 值班與休假行事曆（${getExportScopeLabel(expData, exportScope)}）`,
      `政府公告行政上班時數：${expData.adminHours} 小時`,
      '────────────────────'
    ];

    scopedSummaries.forEach((item) => {
      const s = item.stats;
      const exSign = s.excessHours >= 0 ? '+' : '';
      const otSign = s.afterOvertime >= 0 ? '+' : '';
      const remSign = s.remainingAfter12 >= 0 ? '+' : '';
      lines.push(`${item.employee.name}（${item.employee.title}）`);
      lines.push(`上班 : 總計 ${item.workDays.length} 天 ${FS.formatDateBracket(item.workDays)}`);
      lines.push(`特休 : 總計 ${item.annualDays.length} 天 ${FS.formatDateBracket(item.annualDays)} ｜ 補休 : 總計 ${item.compDays.length} 天 ${FS.formatDateBracket(item.compDays)}`);
      if (item.officialDays.length) {
        lines.push(`公假 : 總計 ${item.officialDays.length} 天 ${FS.formatDateBracket(item.officialDays)}`);
      }
      lines.push(`時數 : 總計 ${s.totalHours}h ｜ 多餘 ${exSign}${s.excessHours}h ｜ 加班上限 ${s.maxOvertime}h ｜ 扣加班餘 ${otSign}${s.afterOvertime}h ｜ 剩餘(扣12) ${remSign}${s.remainingAfter12}h`);
      lines.push('');
    });

    lines.push('📅 每日值班一覽：');
    m.days.forEach((d) => {
      const dateStr = `${expData.month}/${String(d.day).padStart(2, '0')}(${d.weekday})`;
      if (exportScope === 'all') {
        const works = [];
        const leaves = [];
        m.employees.forEach((emp, eIdx) => {
          const cls = FS.classifyShift(d.shifts[eIdx]);
          if (cls.kind === 'work') works.push(emp.name);
          else if (cls.kind !== 'rot') leaves.push(`${emp.name}:${cls.symbol}`);
        });
        const extra = [leaves.length ? `休(${leaves.join('/')})` : '', d.note || ''].filter(Boolean).join(' ');
        lines.push(`${dateStr} 班：${works.join('、') || '無人'}${extra ? ` ｜ ${extra}` : ''}`);
      } else {
        const eIdx = Number(exportScope);
        const cls = FS.classifyShift(d.shifts[eIdx]);
        lines.push(`${dateStr} ${cls.label}(${cls.hoursText})${d.note ? ` · ${d.note}` : ''}`);
      }
    });

    const text = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        showToast('📋 已複製本月值班／休假與時數統計文字，可直接貼上 LINE 群組！');
      }).catch(() => prompt('請複製下方行事曆文字摘要：', text));
    } else {
      prompt('請複製下方行事曆文字摘要：', text);
    }
  }

  // ==================== 初始化與事件綁定 ====================
  function init() {
    const params = new URLSearchParams(window.location.search);
    const paramApi = params.get('api');
    if (paramApi && paramApi.startsWith('https://script.google.com/')) {
      apiUrl = paramApi;
      localStorage.setItem(API_URL_KEY, paramApi);
    } else {
      apiUrl = localStorage.getItem(API_URL_KEY) || '';
    }

    updateSyncIndicators();
    renderLoginMembers();

    document.getElementById('btn-login').addEventListener('click', handleLoginSubmit);
    document.getElementById('pin-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') handleLoginSubmit(); });
    document.getElementById('btn-logout').addEventListener('click', logout);

    document.querySelectorAll('.desktop-nav-btn, .bottom-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // 檢視模式切換（週看板 / 雙週看板 / 月看板 / 直向月表）
    document.querySelectorAll('#view-mode-group .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        scheduleViewMode = btn.dataset.view;
        boardWeekOffset = 0;
        try { localStorage.setItem(VIEW_MODE_KEY, scheduleViewMode); } catch (e) {}
        renderScheduleTab();
      });
    });

    // 精簡多天模式切換
    document.getElementById('btn-toggle-compact').addEventListener('click', () => {
      boardCompact = !boardCompact;
      try { localStorage.setItem(COMPACT_KEY, boardCompact ? '1' : '0'); } catch (e) {}
      syncLayoutControls();
      renderBoardSchedule();
      showToast(boardCompact ? '已切換為「精簡多天」檢視，一次顯示更多天數' : '已切換回「標準卡片」檢視');
    });

    // 收合／展開右側欄以擴大中間班表可視範圍
    function toggleSidebar() {
      sidebarCollapsed = !sidebarCollapsed;
      try { localStorage.setItem(SIDEBAR_KEY, sidebarCollapsed ? '1' : '0'); } catch (e) {}
      syncLayoutControls();
      showToast(sidebarCollapsed ? '已收合右側欄，班表展開至全寬' : '已展開右側快速排班欄');
    }
    document.getElementById('btn-toggle-sidebar').addEventListener('click', toggleSidebar);
    document.getElementById('btn-collapse-sidebar-inner').addEventListener('click', toggleSidebar);

    document.getElementById('btn-prev-week').addEventListener('click', () => {
      if (boardWeekOffset > 0) { boardWeekOffset--; renderBoardSchedule(); }
    });
    document.getElementById('btn-next-week').addEventListener('click', () => {
      const m = getMonthData(currentYm);
      const maxOffset = scheduleViewMode === 'board-biweek' ? 1 : Math.ceil(m.daysInMonth / 7) - 1;
      if (boardWeekOffset < maxOffset) { boardWeekOffset++; renderBoardSchedule(); }
    });

    // 月看板橫向快速捲動與滑鼠滾輪支援
    const boardScrollEl = document.getElementById('board-scroll');
    document.getElementById('btn-scroll-left').addEventListener('click', () => {
      boardScrollEl.scrollBy({ left: -Math.max(320, boardScrollEl.clientWidth * 0.55), behavior: 'smooth' });
    });
    document.getElementById('btn-scroll-right').addEventListener('click', () => {
      boardScrollEl.scrollBy({ left: Math.max(320, boardScrollEl.clientWidth * 0.55), behavior: 'smooth' });
    });
    document.querySelectorAll('.month-jump-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const maxScroll = Math.max(0, boardScrollEl.scrollWidth - boardScrollEl.clientWidth);
        const jump = btn.dataset.jump;
        const targetLeft = jump === 'start' ? 0 : (jump === 'mid' ? Math.round(maxScroll * 0.45) : maxScroll);
        boardScrollEl.scrollTo({ left: targetLeft, behavior: 'smooth' });
      });
    });
    boardScrollEl.addEventListener('wheel', (e) => {
      if (scheduleViewMode !== 'board-month') return;
      const hasOverflow = boardScrollEl.scrollWidth > boardScrollEl.clientWidth + 4;
      if (hasOverflow && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        boardScrollEl.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    }, { passive: false });

    // 快速排班筆刷同步（頂部列 + 桌機右側面板）
    document.querySelectorAll('#quick-brush-strip .brush-chip, #side-brush-list .side-brush-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeBrush = btn.dataset.brush;
        syncBrushButtons();
        if (activeBrush === 'modal') {
          showToast('已切回「點擊詳細編輯」模式');
        } else {
          showToast(`快速排班筆刷：${activeBrush || '上班(空白)'}（點擊班表任一格即可直接填入）`);
        }
      });
    });

    document.getElementById('month-select').addEventListener('change', (e) => {
      currentYm = e.target.value;
      boardWeekOffset = 0;
      resetRequestDraft();
      renderAll();
      if (apiUrl) syncMonthFromCloud(currentYm);
    });
    document.getElementById('btn-refresh-cloud').addEventListener('click', () => syncMonthFromCloud(currentYm));

    document.querySelectorAll('#cell-shift-grid .shift-opt').forEach((btn) => {
      btn.addEventListener('click', () => updateCellShiftSelection(btn.dataset.val));
    });
    document.getElementById('btn-save-cell').addEventListener('click', saveCellEdit);

    document.querySelectorAll('#req-view-group .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        reqViewMode = btn.dataset.reqView;
        renderRequestsTab();
      });
    });
    document.getElementById('btn-reset-req-draft').addEventListener('click', () => {
      resetRequestDraft();
      renderRequestsTab();
      showToast('已還原為目前儲存的需求狀態');
    });
    document.querySelectorAll('#req-mode-bar .mode-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        reqMode = chip.dataset.mode;
        document.querySelectorAll('#req-mode-bar .mode-chip').forEach((c) => c.classList.toggle('active', c === chip));
      });
    });
    document.getElementById('btn-save-requests').addEventListener('click', saveRequestsSubmit);
    document.getElementById('btn-auto-after-req').addEventListener('click', async () => {
      await saveRequestsSubmit();
      openAutoModal();
    });

    document.getElementById('btn-save-admin-hours').addEventListener('click', saveHoursSettings);

    document.getElementById('subtab-edit').addEventListener('click', () => { historySubtab = 'edit'; renderHistoryTab(); });
    document.getElementById('subtab-request').addEventListener('click', () => { historySubtab = 'request'; renderHistoryTab(); });
    document.getElementById('history-emp-filter').addEventListener('change', renderHistoryTab);
    document.getElementById('history-month-filter').addEventListener('change', renderHistoryTab);
    document.getElementById('history-search').addEventListener('input', renderHistoryTab);

    document.getElementById('btn-open-auto').addEventListener('click', openAutoModal);
    document.getElementById('btn-brush-open-auto').addEventListener('click', openAutoModal);
    document.getElementById('btn-side-auto').addEventListener('click', openAutoModal);
    document.getElementById('btn-side-requests').addEventListener('click', () => switchTab('requests'));

    // 匯出當月行事曆入口與按鈕
    document.getElementById('btn-open-export').addEventListener('click', openExportModal);
    document.getElementById('btn-brush-open-export').addEventListener('click', openExportModal);
    document.getElementById('btn-side-export').addEventListener('click', openExportModal);
    document.querySelectorAll('#export-scope-group .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        exportScope = btn.dataset.scope;
        renderExportModalPreview();
      });
    });
    document.getElementById('btn-export-png').addEventListener('click', exportCalendarPng);
    document.getElementById('btn-export-print').addEventListener('click', exportCalendarPrint);
    document.getElementById('btn-export-ics').addEventListener('click', exportCalendarIcs);
    document.getElementById('btn-export-csv').addEventListener('click', exportCalendarCsv);
    document.getElementById('btn-export-copy').addEventListener('click', exportCalendarCopyText);

    // 自動排假雙模式（亂數填空 / 輪流填空）切換
    document.querySelectorAll('#auto-mode-grid .auto-mode-card').forEach((card) => {
      card.addEventListener('click', () => {
        autoScheduleMode = card.dataset.autoMode;
        syncAutoModeUI();
        runAutoPreview();
      });
    });
    document.getElementById('auto-rr-start').addEventListener('change', runAutoPreview);
    document.getElementById('auto-basic-toggle').addEventListener('change', (e) => {
      document.getElementById('auto-quota-wrap').style.opacity = e.target.checked ? '1' : '0.45';
      runAutoPreview();
    });
    document.getElementById('btn-run-preview').addEventListener('click', runAutoPreview);
    document.getElementById('btn-apply-auto').addEventListener('click', applyAutoSchedule);

    document.getElementById('btn-open-sync-from-login').addEventListener('click', () => openModal('modal-sync'));
    document.getElementById('btn-sync-modal').addEventListener('click', () => openModal('modal-sync'));
    document.getElementById('btn-save-api-url').addEventListener('click', saveApiUrl);
    document.getElementById('btn-copy-share-link').addEventListener('click', copyShareLink);
    document.getElementById('btn-copy-gas-code').addEventListener('click', copyGasCode);
    document.getElementById('btn-clear-api-url').addEventListener('click', () => {
      apiUrl = '';
      localStorage.removeItem(API_URL_KEY);
      updateSyncIndicators();
      showToast('已切回本機預載模式');
    });

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-backdrop').forEach((bg) => {
      bg.addEventListener('click', (e) => { if (e.target === bg) bg.classList.add('hidden'); });
    });

    try {
      const savedUser = sessionStorage.getItem(USER_KEY);
      if (savedUser) {
        currentUser = JSON.parse(savedUser);
        enterApp();
      }
    } catch (e) {}
  }

  document.addEventListener('DOMContentLoaded', init);
})();
