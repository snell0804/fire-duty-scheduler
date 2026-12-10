/**
 * 火調三劍客＿打火鑑識人員排班系統 — 前端互動與試算表同步 (app.js)
 */
(function () {
  'use strict';

  const FS = window.FireScheduler;
  const STORAGE_KEY = 'fire_duty_scheduler_v1_state';
  const API_URL_KEY = 'fire_duty_scheduler_api_url';
  const USER_KEY = 'fire_duty_scheduler_user';

  const AVAILABLE_MONTHS = [
    '11512', '11601', '11602', '11603', '11604', '11605',
    '11606', '11607', '11608', '11609', '11610', '11611', '11612'
  ];

  // ==================== 應用程式狀態 ====================
  let apiUrl = '';
  let currentUser = null;
  let currentYm = '11601';
  let activeTab = 'schedule';
  let historySubtab = 'edit'; // 'edit' | 'request'
  let selectedLoginEmpId = 'EMP1';

  // 本地資料儲存庫（未綁定 Apps Script 時提供完整體驗，綁定後與 Google 試算表雙向同步）
  let store = loadLocalStore();

  // 需求編輯暫存
  let reqEmpIndex = 0;
  let reqMode = 'off-休';
  let draftReqOff = [];
  let draftReqOn = [];

  // 單格編輯暫存
  let editingCell = null; // { dayIndex, empIndex, selectedVal }

  // 自動排假預覽暫存
  let autoPreviewResult = null;

  function nowStr() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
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

  // ==================== API 通訊層（Google Apps Script） ====================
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
    if (!json.ok) {
      throw new Error(json.error || '試算表同步失敗');
    }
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
        // 補上 isWeekend 屬性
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

  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
  }

  function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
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
    FS.DEFAULT_EMPLOYEES.forEach((emp) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'member-btn' + (emp.id === selectedLoginEmpId ? ' selected' : '');
      btn.innerHTML = `
        <span class="m-name">${emp.name}</span>
        <span class="m-meta">${emp.title}${emp.role !== '管理者' ? ` · 加班上限 ${emp.maxOvertime}h` : ' · 全部權限'}</span>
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
          id: found.id,
          name: found.name,
          title: found.title,
          role: found.role,
          maxOvertime: found.maxOvertime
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

    // 預設將需求填寫對象設為自己（若是管理者則預設第一位）
    const idx = ['EMP1', 'EMP2', 'EMP3'].indexOf(currentUser.id);
    reqEmpIndex = idx >= 0 ? idx : 0;

    populateMonthSelectors();
    resetRequestDraft();
    renderAll();

    if (apiUrl) {
      syncMonthFromCloud(currentYm);
    }
  }

  function logout() {
    currentUser = null;
    sessionStorage.removeItem(USER_KEY);
    document.getElementById('app-shell').classList.add('hidden');
    document.getElementById('login-screen').classList.remove('hidden');
    document.getElementById('pin-input').value = '';
  }

  // ==================== 月份與導覽切換 ====================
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

  function renderAll() {
    renderStatusBanner();
    renderScheduleTab();
    renderRequestsTab();
    renderHoursTab();
    renderHistoryTab();
  }

  // ==================== 狀態檢核列 ====================
  function renderStatusBanner() {
    const m = getMonthData(currentYm);
    const val = FS.validateSchedule(m);
    const banner = document.getElementById('status-banner');
    const textEl = document.getElementById('status-banner-text');

    banner.className = 'status-banner';
    if (val.errors.length > 0) {
      banner.classList.add('danger');
      textEl.innerHTML = `<strong>⚠️ 發現 ${val.errors.length} 項必要規則違反：</strong>${val.errors.map((e) => e.message).join('；')}`;
    } else if (val.warnings.length > 0) {
      banner.classList.add('warn');
      const topWarns = val.warnings.slice(0, 3).map((w) => w.message).join('；');
      const more = val.warnings.length > 3 ? `（另有 ${val.warnings.length - 3} 項提醒）` : '';
      textEl.innerHTML = `<strong>📋 每日人力皆 ≥ 1 人，提醒 ${val.warnings.length} 項：</strong>${topWarns}${more}`;
    } else {
      banner.classList.add('ok');
      const sumStr = val.stats.map((s) => `${s.employee.name} ${s.work}天(多餘${s.excessHours}h)`).join(' ｜ ');
      textEl.innerHTML = `<strong>✅ 全月排班規則完全合規（每日 ≥ 1 人、連上 ≤ 2 天、連休 ≥ 2 天）</strong><div style="margin-top:3px;font-size:12px;">${sumStr}</div>`;
    }
  }

  // ==================== TAB 1: 月班表 ====================
  function shiftClass(val) {
    if (!val) return 'shift-work';
    if (val.startsWith('休')) return 'shift-annual';
    if (val.startsWith('補')) return 'shift-comp';
    if (val.startsWith('公')) return 'shift-official';
    return 'shift-rot';
  }

  function renderScheduleTab() {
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

      // 日期與星期
      const tdDate = document.createElement('td');
      tdDate.className = 'date-cell tabular';
      tdDate.innerHTML = `<span class="date-num">${dayObj.day}</span><span class="date-dow">(${dayObj.weekday})</span>`;
      tr.appendChild(tdDate);

      // 三位同仁排班格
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
          <span>${val || '&nbsp;'}</span>
          ${hasOff ? '<span class="req-dot off" title="不可上班需求：' + dayObj.reqOff[e] + '"></span>' : ''}
          ${hasOn ? '<span class="req-dot on" title="需要上班需求"></span>' : ''}
        `;
        btn.addEventListener('click', () => openCellEditor(dIdx, e));
        td.appendChild(btn);
        tr.appendChild(td);
      }

      // 上班人數
      const tdStaff = document.createElement('td');
      const badgeCls = workCount === 0 ? 'zero' : (workCount >= 2 ? 'ok-spare' : '');
      tdStaff.innerHTML = `<span class="staff-badge tabular ${badgeCls}">${workCount}</span>`;
      tr.appendChild(tdStaff);

      // 備註
      const tdNote = document.createElement('td');
      tdNote.className = 'note-cell';
      tdNote.innerHTML = dayObj.note ? escapeHtml(dayObj.note) : '<span class="note-placeholder">—</span>';
      tdNote.addEventListener('click', () => openCellEditor(dIdx, 0));
      tr.appendChild(tdNote);

      tbody.appendChild(tr);
    });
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
    if (dayObj.reqOff[empIndex]) reqParts.push(`🟠 該員填報不可上班（${dayObj.reqOff[empIndex]}）`);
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

    // 即時防呆警告：檢查改完後是否會變成 0 人上班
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
      addLocalEditLog(
        currentYm,
        currentUser.name,
        '手動修改班表',
        dateTag,
        emp.name,
        oldVal || '上班(空白)',
        selectedVal || '上班(空白)',
        reason
      );
    }
    if (oldNote !== newNote) {
      dayObj.note = newNote;
      addLocalEditLog(
        currentYm,
        currentUser.name,
        '修改備註',
        dateTag,
        '備註欄',
        oldNote || '(空)',
        newNote || '(空)',
        reason
      );
    }
    saveLocalStore();
    closeModal('modal-cell');
    renderAll();

    if (apiUrl) {
      try {
        showToast('正在同步至 Google 試算表...');
        await apiCall({
          action: 'updateCell',
          ym: currentYm,
          day: dayObj.day,
          empIndex,
          value: selectedVal,
          note: newNote,
          reason,
          operator: currentUser.name
        });
        showToast('✅ 已更新並同步至 Google 試算表');
      } catch (err) {
        showToast('⚠️ 本地已更新，但試算表同步失敗：' + err.message);
      }
    } else {
      showToast('✅ 已修改班表並寫入編輯歷程');
    }
  }

  // ==================== TAB 2: 填寫需求（不可上班／需要上班） ====================
  function resetRequestDraft() {
    const m = getMonthData(currentYm);
    draftReqOff = m.days.map((d) => d.reqOff[reqEmpIndex] || '');
    draftReqOn = m.days.map((d) => d.reqOn[reqEmpIndex] || '');
  }

  function renderRequestsTab() {
    const m = getMonthData(currentYm);
    const empSel = document.getElementById('req-emp-select');
    empSel.innerHTML = '';
    m.employees.forEach((emp, i) => {
      const opt = document.createElement('option');
      opt.value = i;
      opt.textContent = `${emp.name}（${emp.title}）`;
      if (i === reqEmpIndex) opt.selected = true;
      // 非管理者也可切換檢視或代填，預設選定本人
      empSel.appendChild(opt);
    });

    const cal = document.getElementById('request-calendar');
    cal.innerHTML = '';

    // 星期表頭
    FS.WEEKDAYS.forEach((w, idx) => {
      const h = document.createElement('div');
      h.className = 'cal-dow' + (idx === 0 ? ' sun' : idx === 6 ? ' sat' : '');
      h.textContent = w;
      cal.appendChild(h);
    });

    // 月初空白格
    const firstDow = new Date(m.year, m.month - 1, 1).getDay();
    for (let k = 0; k < firstDow; k++) {
      const empty = document.createElement('div');
      empty.className = 'cal-day empty';
      cal.appendChild(empty);
    }

    // 每日格子
    m.days.forEach((dayObj, i) => {
      const myOff = draftReqOff[i] || '';
      const myOn = draftReqOn[i] || '';

      // 統計另兩位同仁該日需求，避免撞期
      const peers = [];
      let peerOffCount = 0;
      for (let e = 0; e < 3; e++) {
        if (e === reqEmpIndex) continue;
        const shortName = m.employees[e].name.slice(-1);
        if (dayObj.reqOff[e]) {
          peerOffCount++;
          peers.push(`<span class="peer-pill p-off">${shortName}休</span>`);
        } else if (dayObj.reqOn[e]) {
          peers.push(`<span class="peer-pill p-on">${shortName}上</span>`);
        }
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cal-day';
      if (dayObj.isWeekend) btn.classList.add('weekend');
      if (myOff) btn.classList.add('has-off');
      if (myOn) btn.classList.add('has-on');
      if (myOff && peerOffCount >= 2) btn.classList.add('conflict-risk');

      let tagHtml = '<span style="font-size:10px;color:#CBD5E1;">—</span>';
      if (myOff) tagHtml = `<span class="cal-tag off">休:${myOff}</span>`;
      else if (myOn) tagHtml = '<span class="cal-tag on">需上班</span>';

      btn.innerHTML = `
        <span class="cal-num tabular">${dayObj.day}</span>
        ${tagHtml}
        <div class="cal-peers">${peers.join('')}</div>
      `;

      btn.addEventListener('click', () => {
        if (reqMode === 'clear') {
          draftReqOff[i] = '';
          draftReqOn[i] = '';
        } else if (reqMode === 'on') {
          if (draftReqOn[i]) {
            draftReqOn[i] = '';
          } else {
            draftReqOn[i] = '上班';
            draftReqOff[i] = '';
          }
        } else if (reqMode.startsWith('off-')) {
          const sym = reqMode.split('-')[1];
          if (draftReqOff[i] === sym) {
            draftReqOff[i] = '';
          } else {
            if (peerOffCount >= 2) {
              showToast(`⚠️ 提醒：${dayObj.day}日另 2 位組員皆已填排休，若 3 人同休會違反每日至少 1 人上班！`);
            }
            draftReqOff[i] = sym;
            draftReqOn[i] = '';
          }
        }
        renderRequestsTab();
      });

      cal.appendChild(btn);
    });

    // 摘要方塊
    const offList = [];
    const onList = [];
    for (let i = 0; i < m.daysInMonth; i++) {
      if (draftReqOff[i]) offList.push(`${i + 1}日(${draftReqOff[i]})`);
      if (draftReqOn[i]) onList.push(`${i + 1}日`);
    }
    const empName = m.employees[reqEmpIndex].name;
    document.getElementById('req-summary-box').innerHTML = `
      <div style="font-weight:800;margin-bottom:4px;">${empName} 本月待提交需求摘要</div>
      <div>🟠 <strong>不可上班／想排休（${offList.length}天）：</strong>${offList.length ? offList.join('、') : '尚未選擇'}</div>
      <div style="margin-top:4px;">🔵 <strong>需要上班／想上班（${onList.length}天）：</strong>${onList.length ? onList.join('、') : '尚未選擇'}</div>
    `;
  }

  async function saveRequestsSubmit() {
    const m = getMonthData(currentYm);
    const empName = m.employees[reqEmpIndex].name;
    const reason = document.getElementById('req-reason-input').value.trim();

    const changedOff = [];
    const changedOn = [];
    const cleared = [];

    for (let i = 0; i < m.daysInMonth; i++) {
      const d = i + 1;
      const oldOff = m.days[i].reqOff[reqEmpIndex] || '';
      const oldOn = m.days[i].reqOn[reqEmpIndex] || '';
      const newOff = draftReqOff[i] || '';
      const newOn = draftReqOn[i] || '';

      const dateTag = `${currentYm.slice(0, 3)}/${currentYm.slice(3, 5)}/${String(d).padStart(2, '0')}`;
      if (newOff !== oldOff) {
        if (newOff) changedOff.push(`${dateTag}(${newOff})`);
        else if (oldOff) cleared.push(`${dateTag}(取消休:${oldOff})`);
      }
      if (newOn !== oldOn) {
        if (newOn) changedOn.push(`${dateTag}(需上班)`);
        else if (oldOn) cleared.push(`${dateTag}(取消需上班)`);
      }

      m.days[i].reqOff[reqEmpIndex] = newOff;
      m.days[i].reqOn[reqEmpIndex] = newOn;
    }

    if (!changedOff.length && !changedOn.length && !cleared.length) {
      showToast('需求內容沒有變更');
      return;
    }

    if (changedOff.length) {
      addLocalRequestLog(currentYm, empName, '提出排休需求', changedOff.join(', '), '不可上班／想排休', reason, '待排班');
    }
    if (changedOn.length) {
      addLocalRequestLog(currentYm, empName, '提出上班需求', changedOn.join(', '), '需要上班／想上班', reason, '待排班');
    }
    if (cleared.length) {
      addLocalRequestLog(currentYm, empName, '取消／調整需求', cleared.join(', '), '清除原需求', reason, '已取消');
    }

    const summary = [...changedOff, ...changedOn, ...cleared].join('、');
    addLocalEditLog(currentYm, currentUser.name, '提交排班需求', '多日', empName, '-', summary, reason || '由手機網站提交');
    saveLocalStore();
    document.getElementById('req-reason-input').value = '';
    renderAll();

    if (apiUrl) {
      try {
        showToast('正在將需求同步至 Google 試算表...');
        await apiCall({
          action: 'saveRequests',
          ym: currentYm,
          empIndex: reqEmpIndex,
          reqOff: draftReqOff,
          reqOn: draftReqOn,
          reason,
          operator: currentUser.name
        });
        showToast('✅ 需求已提交並寫入 Google 試算表與歷程！');
      } catch (err) {
        showToast('⚠️ 本地已記錄，試算表同步失敗：' + err.message);
      }
    } else {
      showToast('✅ 需求已儲存並寫入「提出需求歷史」');
    }
  }

  // ==================== TAB 3: 工時與加班統計 ====================
  function renderHoursTab() {
    const m = getMonthData(currentYm);
    document.getElementById('admin-hours-input').value = m.adminHours;

    const val = FS.validateSchedule(m);
    const grid = document.getElementById('hours-grid');
    grid.innerHTML = '';

    val.stats.forEach((st, idx) => {
      const emp = st.employee;
      const isDanger = st.remainingAfter12 < -12;
      const isTight = !isDanger && st.remainingAfter12 < 0;
      const badgeCls = isDanger ? 'danger' : (isTight ? 'warn' : 'safe');
      const badgeTxt = isDanger ? '⚠️ 時數不足(<-12)' : (isTight ? '注意餘額' : '✅ 時數充足');

      const card = document.createElement('div');
      card.className = 'emp-hour-card';
      card.innerHTML = `
        <div class="emp-card-top">
          <div>
            <div class="emp-card-name">${emp.name}</div>
            <div class="emp-card-title">${emp.title} · 基本目標 15 天</div>
          </div>
          <span class="safety-badge ${badgeCls}">${badgeTxt}</span>
        </div>

        <div class="breakdown-grid tabular">
          <div class="b-cell">
            <div class="b-label">上班</div>
            <div class="b-val">${st.work}</div>
            <div class="b-sub">${st.workH}h</div>
          </div>
          <div class="b-cell">
            <div class="b-label">輪休○</div>
            <div class="b-val">${st.rot}</div>
            <div class="b-sub">0h</div>
          </div>
          <div class="b-cell">
            <div class="b-label">補休</div>
            <div class="b-val">${st.comp}</div>
            <div class="b-sub">+${st.compH}h</div>
          </div>
          <div class="b-cell">
            <div class="b-label">特休</div>
            <div class="b-val">${st.annual}</div>
            <div class="b-sub">+${st.annualH}h</div>
          </div>
          <div class="b-cell">
            <div class="b-label">公假</div>
            <div class="b-val">${st.official}</div>
            <div class="b-sub">+${st.officialH}h</div>
          </div>
        </div>

        <div class="metric-rows tabular">
          <div class="metric-row">
            <span>當月總計時數</span>
            <strong>${st.totalHours} 小時</strong>
          </div>
          <div class="metric-row">
            <span>減：政府公告行政時數</span>
            <span>－ ${st.adminHours} 小時</span>
          </div>
          <div class="metric-row highlight">
            <span>多餘時數（扣行政時數）</span>
            <strong>${st.excessHours >= 0 ? '+' : ''}${st.excessHours} 小時</strong>
          </div>
          <div class="metric-row">
            <span>可報加班時數上限</span>
            <span style="display:inline-flex;align-items:center;gap:4px;">
              <input class="inline-num-input emp-ot-input tabular" data-emp-idx="${idx}" type="number" min="0" max="150" value="${emp.maxOvertime}" /> h
            </span>
          </div>
          <div class="metric-row">
            <span>扣可報加班後結餘</span>
            <strong>${st.afterOvertime >= 0 ? '+' : ''}${st.afterOvertime} 小時</strong>
          </div>
          <div class="metric-row final ${isDanger ? 'danger' : ''}">
            <span>剩餘時數（已扣12，不可小於 -12）</span>
            <strong>${st.remainingAfter12 >= 0 ? '+' : ''}${st.remainingAfter12} 小時</strong>
          </div>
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
          action: 'updateMonthSettings',
          ym: currentYm,
          adminHours: newAdminH,
          maxOvertimes: newOts,
          operator: currentUser.name
        });
        showToast('✅ 時數設定已更新並同步至 Google 試算表');
      } catch (err) {
        showToast('⚠️ 本地已更新，試算表同步失敗：' + err.message);
      }
    } else {
      showToast('✅ 時數設定已更新並寫入歷程');
    }
  }

  // ==================== TAB 4: 更新歷程（編輯歷史 ＋ 提出需求歷史） ====================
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
        const badgeCls = l.actionType.includes('自動') ? 'auto' : (l.actionType.includes('需求') ? 'req' : 'edit');
        const card = document.createElement('div');
        card.className = 'log-card';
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
        card.className = 'log-card';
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

  // ==================== 自動排假 Modal ====================
  function openAutoModal() {
    autoPreviewResult = null;
    document.getElementById('auto-preview-result').classList.add('hidden');
    document.getElementById('btn-apply-auto').classList.add('hidden');
    openModal('modal-auto');
    runAutoPreview();
  }

  function runAutoPreview() {
    const m = getMonthData(currentYm);
    const includeBasicLeaves = document.getElementById('auto-basic-toggle').checked;
    const basicAnnual = Number(document.getElementById('quota-annual').value) || 0;
    const basicComp = Number(document.getElementById('quota-comp').value) || 0;
    const basicExtraOff = Number(document.getElementById('quota-extra-off').value) || 0;

    const res = FS.autoSchedule(m, {
      includeBasicLeaves,
      basicAnnual,
      basicComp,
      basicExtraOff
    });

    const box = document.getElementById('auto-preview-result');
    const applyBtn = document.getElementById('btn-apply-auto');
    box.classList.remove('hidden');

    if (!res.ok) {
      autoPreviewResult = null;
      applyBtn.classList.add('hidden');
      box.innerHTML = `<div style="color:var(--primary);font-weight:700;">⚠️ 無法自動排假（偵測到需求衝突）：</div><div style="margin-top:6px;white-space:pre-line;">${escapeHtml(res.error)}</div>`;
      return;
    }

    autoPreviewResult = { res, opts: { includeBasicLeaves, basicAnnual, basicComp, basicExtraOff } };
    applyBtn.classList.remove('hidden');

    const lines = res.validation.stats.map((st, idx) => {
      const extraTxt = res.placedExtra[idx].length ? `（自動補排：${res.placedExtra[idx].join('、')}）` : '';
      return `<div style="margin-bottom:4px;">• <strong>${st.employee.name}</strong>：上班 ${st.work} 天｜補 ${st.comp}｜休 ${st.annual}｜公 ${st.official}｜多餘 <strong>${st.excessHours}h</strong>｜扣加班餘 <strong>${st.afterOvertime}h</strong> <span style="color:var(--text-secondary);font-size:12px;">${extraTxt}</span></div>`;
    }).join('');

    const warnHtml = res.validation.warnings.length
      ? `<div style="margin-top:8px;color:#B45309;font-size:12px;">⚠️ 提醒：${res.validation.warnings.map((w) => w.message).join('；')}</div>`
      : `<div style="margin-top:8px;color:#166534;font-weight:700;font-size:12px;">✅ 檢核通過：每日 ≥ 1 人上班、連上 ≤ 2 天、連休 ≥ 2 天！</div>`;

    box.innerHTML = `
      <div style="font-weight:800;margin-bottom:6px;">試算完成（預計異動 ${res.diffCount} 格）</div>
      ${lines}
      ${warnHtml}
    `;
  }

  async function applyAutoSchedule() {
    if (!autoPreviewResult) return;
    const { res, opts } = autoPreviewResult;
    const m = getMonthData(currentYm);

    for (let d = 0; d < m.daysInMonth; d++) {
      m.days[d].shifts = [...res.shiftsMatrix[d]];
    }

    const modeDesc = opts.includeBasicLeaves
      ? `含基本假別（休×${opts.basicAnnual}、補×${opts.basicComp}、○×${opts.basicExtraOff}）`
      : '純 2休2上＋組員需求';
    const statSummary = res.validation.stats.map((s) => `${s.employee.name}:${s.work}天`).join(' / ');

    addLocalEditLog(
      currentYm,
      currentUser.name,
      '執行自動排假',
      `全月(1~${m.daysInMonth}日)`,
      '全體(3人)',
      `異動 ${res.diffCount} 格`,
      statSummary,
      modeDesc
    );

    // 將待排班的需求狀態更新為已排入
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
          action: 'saveSchedule',
          ym: currentYm,
          shiftsMatrix: res.shiftsMatrix,
          actionType: '執行自動排假',
          note: `${modeDesc}｜${statSummary}`,
          operator: currentUser.name
        });
        showToast('✅ 自動排假已套用並同步至 Google 試算表！');
      } catch (err) {
        showToast('⚠️ 本地已套用，試算表同步失敗：' + err.message);
      }
    } else {
      showToast('✅ 自動排假已套用並寫入編輯歷程！');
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
      if (currentUser) {
        await syncMonthFromCloud(currentYm);
      }
    } catch (err) {
      showToast('❌ 連線失敗：' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '儲存並測試連線';
    }
  }

  function copyShareLink() {
    const url = document.getElementById('api-url-input').value.trim() || apiUrl;
    if (!url) {
      showToast('請先填入 Apps Script 網址再產生組員連結');
      return;
    }
    const base = window.location.origin + window.location.pathname;
    const shareUrl = `${base}?api=${encodeURIComponent(url)}`;
    navigator.clipboard.writeText(shareUrl).then(() => {
      showToast('📋 已複製組員專用連結！傳到 LINE 群組點開即可自動連線');
    }).catch(() => {
      prompt('請複製下方組員專用連結：', shareUrl);
    });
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

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ==================== 初始化與事件綁定 ====================
  function init() {
    // 支援網址參數 ?api=... 自動綁定 Google 試算表（組員手機點連結免設定！）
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

    // 登入事件
    document.getElementById('btn-login').addEventListener('click', handleLoginSubmit);
    document.getElementById('pin-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handleLoginSubmit();
    });
    document.getElementById('btn-logout').addEventListener('click', logout);

    // 導覽切換
    document.querySelectorAll('.desktop-nav-btn, .bottom-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // 月份切換
    document.getElementById('month-select').addEventListener('change', (e) => {
      currentYm = e.target.value;
      resetRequestDraft();
      renderAll();
      if (apiUrl) syncMonthFromCloud(currentYm);
    });
    document.getElementById('btn-refresh-cloud').addEventListener('click', () => syncMonthFromCloud(currentYm));

    // 單格編輯 Modal
    document.querySelectorAll('#cell-shift-grid .shift-opt').forEach((btn) => {
      btn.addEventListener('click', () => updateCellShiftSelection(btn.dataset.val));
    });
    document.getElementById('btn-save-cell').addEventListener('click', saveCellEdit);

    // 需求編輯
    document.getElementById('req-emp-select').addEventListener('change', (e) => {
      reqEmpIndex = Number(e.target.value);
      resetRequestDraft();
      renderRequestsTab();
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

    // 工時設定
    document.getElementById('btn-save-admin-hours').addEventListener('click', saveHoursSettings);

    // 更新歷程篩選
    document.getElementById('subtab-edit').addEventListener('click', () => { historySubtab = 'edit'; renderHistoryTab(); });
    document.getElementById('subtab-request').addEventListener('click', () => { historySubtab = 'request'; renderHistoryTab(); });
    document.getElementById('history-emp-filter').addEventListener('change', renderHistoryTab);
    document.getElementById('history-month-filter').addEventListener('change', renderHistoryTab);
    document.getElementById('history-search').addEventListener('input', renderHistoryTab);

    // 自動排假 Modal
    document.getElementById('btn-open-auto').addEventListener('click', openAutoModal);
    document.getElementById('auto-basic-toggle').addEventListener('change', (e) => {
      document.getElementById('auto-quota-wrap').style.opacity = e.target.checked ? '1' : '0.45';
    });
    document.getElementById('btn-run-preview').addEventListener('click', runAutoPreview);
    document.getElementById('btn-apply-auto').addEventListener('click', applyAutoSchedule);

    // Google 試算表連動 Modal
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

    // 關閉 Modal
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-backdrop').forEach((bg) => {
      bg.addEventListener('click', (e) => {
        if (e.target === bg) bg.classList.add('hidden');
      });
    });

    // 還原 session 登入狀態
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
