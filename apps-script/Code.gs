/**
 * 火調三劍客＿打火鑑識人員排班系統 — Google Apps Script 後端 (Code.gs)
 *
 * 部署方式：
 * 1. 在 Google 試算表點選「擴充功能」→「Apps Script」
 * 2. 完整貼上本程式碼並儲存
 * 3. 點選右上角「部署」→「新增部署作業」→ 類型「網頁應用程式」
 *    - 執行身分：我
 *    - 誰可以存取：所有人
 * 4. 複製網頁應用程式網址貼到公開 HTML 排班網站即可雙向同步！
 */

const SHEET_CFG = '基本設定與帳號';
const SHEET_REQ = '需求申請紀錄';
const SHEET_LOG = '編輯更新歷程';

const ROC_OFFSET = 1911;

/* =========================================================
 * 1. Google 試算表自訂選單（可直接於試算表內操作）
 * ========================================================= */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🚒 火調排班系統')
    .addItem('🎲 自動排假：1. 亂數填空（含基本 休×1、補×1、○×1）', 'menuAutoScheduleRandom')
    .addItem('🔄 自動排假：2. 輪流填空（含基本 休×1、補×1、○×1）', 'menuAutoScheduleRoundRobin')
    .addItem('⚡ 自動排假：純 2休2上＋組員需求', 'menuAutoSchedulePure')
    .addSeparator()
    .addItem('📅 建立新月份排班分頁', 'menuCreateMonthSheet')
    .addItem('✅ 檢核本月排班規則與工時', 'menuValidateCurrentMonth')
    .addToUi();
}

function menuAutoScheduleRandom() {
  runMenuAutoSchedule_('random', true);
}

function menuAutoScheduleRoundRobin() {
  runMenuAutoSchedule_('round-robin', true);
}

function menuAutoSchedulePure() {
  runMenuAutoSchedule_('round-robin', false);
}

function runMenuAutoSchedule_(mode, includeBasicLeaves) {
  const ui = SpreadsheetApp.getUi();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const name = sheet.getName();
  if (!/^\d{5}$/.test(name)) {
    ui.alert('請先切換到月份排班分頁（例如 11601），再執行自動排假。');
    return;
  }
  const res = executeAutoScheduleForMonth_(name, {
    mode: mode,
    startEmpIndex: -1,
    includeBasicLeaves: includeBasicLeaves,
    basicAnnual: 1,
    basicComp: 1,
    basicExtraOff: 1,
    operator: '試算表選單'
  });
  if (!res.ok) {
    ui.alert('⚠️ 自動排假無法完成：\n' + res.error);
    return;
  }
  ui.alert(
    '✅ 自動排假完成！（' + name + '｜' + (res.modeLabel || mode) + '）\n\n' +
    res.summaryText +
    '\n已自動寫入「編輯更新歷程」分頁。'
  );
}

function menuCreateMonthSheet() {
  const ui = SpreadsheetApp.getUi();
  const prompt = ui.prompt('建立新月份排班分頁', '請輸入民國年月（5碼，例如 11602 代表 116年2月）：', ui.ButtonSet.OK_CANCEL);
  if (prompt.getSelectedButton() !== ui.Button.OK) return;
  const ym = prompt.getResponseText().trim();
  if (!/^\d{5}$/.test(ym)) {
    ui.alert('格式錯誤，請輸入 5 碼民國年月（例如 11602）。');
    return;
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss.getSheetByName(ym)) {
    ui.alert('分頁「' + ym + '」已存在！');
    return;
  }
  createMonthSheet_(ym, '試算表選單');
  ui.alert('✅ 已建立新月份分頁「' + ym + '」！');
}

function menuValidateCurrentMonth() {
  const ui = SpreadsheetApp.getUi();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const name = sheet.getName();
  if (!/^\d{5}$/.test(name)) {
    ui.alert('請先切換到月份排班分頁（例如 11601）。');
    return;
  }
  const data = readMonthData_(name);
  const report = validateScheduleRules_(data.days, data.employees, data.adminHours, data.rules);
  ui.alert(report.summaryText);
}

/* =========================================================
 * 2. Web App API 入口（供公開 HTML 手機網站連動）
 * ========================================================= */
function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = params.action || 'ping';
    let result;
    if (action === 'ping') {
      const cfg = readConfig_();
      result = {
        ok: true,
        app: 'fire-duty-scheduler',
        spreadsheetId: SpreadsheetApp.getActiveSpreadsheet().getId(),
        spreadsheetName: SpreadsheetApp.getActiveSpreadsheet().getName(),
        months: listMonthSheets_(),
        employees: cfg.employees.map(function (emp) {
          return { id: emp.id, name: emp.name, title: emp.title, role: emp.role, maxOvertime: emp.maxOvertime };
        })
      };
    } else if (action === 'getMonth') {
      const ym = params.ym || listMonthSheets_()[0] || '11601';
      result = { ok: true, data: readMonthData_(ym), months: listMonthSheets_() };
    } else if (action === 'getHistory') {
      const ymFilter = params.ym || '';
      result = {
        ok: true,
        editLogs: readEditLogs_(ymFilter),
        requestLogs: readRequestLogs_(ymFilter)
      };
    } else {
      result = { ok: false, error: '未知的 action: ' + action };
    }
    return jsonResponse_(result);
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const action = body.action || '';
    let result;

    if (action === 'login') {
      result = handleLogin_(body.empId, body.pin);
    } else if (action === 'getMonth') {
      const ym = body.ym || listMonthSheets_()[0] || '11601';
      if (body.createIfMissing && !SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ym)) {
        createMonthSheet_(ym, body.operator || '網頁系統');
      }
      result = { ok: true, data: readMonthData_(ym), months: listMonthSheets_() };
    } else if (action === 'updateCell') {
      result = handleUpdateCell_(body);
    } else if (action === 'saveRequests') {
      result = handleSaveRequests_(body);
    } else if (action === 'saveSchedule') {
      result = handleSaveSchedule_(body);
    } else if (action === 'autoSchedule') {
      result = executeAutoScheduleForMonth_(body.ym, body);
    } else if (action === 'updateMonthSettings') {
      result = handleUpdateMonthSettings_(body);
    } else if (action === 'createMonth') {
      createMonthSheet_(body.ym, body.operator || '網頁系統');
      result = { ok: true, data: readMonthData_(body.ym), months: listMonthSheets_() };
    } else if (action === 'getHistory') {
      result = {
        ok: true,
        editLogs: readEditLogs_(body.ym || ''),
        requestLogs: readRequestLogs_(body.ym || '')
      };
    } else {
      result = { ok: false, error: '未知的操作：' + action };
    }
    return jsonResponse_(result);
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* =========================================================
 * 3. 讀取設定與月份資料
 * ========================================================= */
function listMonthSheets_() {
  return SpreadsheetApp.getActiveSpreadsheet()
    .getSheets()
    .map(function (s) { return s.getName(); })
    .filter(function (n) { return /^\d{5}$/.test(n); })
    .sort()
    .reverse();
}

function readConfig_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_CFG);
  const vals = sh.getDataRange().getDisplayValues();
  const employees = [];
  for (let r = 1; r <= 4; r++) {
    if (!vals[r] || !vals[r][0]) continue;
    employees.push({
      id: String(vals[r][0]).trim(),
      name: String(vals[r][1]).trim(),
      title: String(vals[r][2]).trim(),
      maxOvertime: Number(vals[r][3]) || 0,
      pin: String(vals[r][4]).trim(),
      role: String(vals[r][5]).trim(),
      active: String(vals[r][6]).trim() !== '否'
    });
  }
  const rules = {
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
  const ruleMap = {
    WORK_HOURS: 'workHours',
    COMP_HOURS: 'compHours',
    ANNUAL_HOURS: 'annualHours',
    OFFICIAL_HOURS: 'officialHours',
    ROTATION_HOURS: 'rotationHours',
    TARGET_WORK_DAYS: 'targetWorkDays',
    MAX_CONSEC_WORK: 'maxConsecWork',
    MIN_CONSEC_OFF: 'minConsecOff',
    MIN_DAILY_STAFF: 'minDailyStaff'
  };
  const adminHoursTable = {};
  for (let r = 7; r < vals.length; r++) {
    const code = String(vals[r][0] || '').trim();
    if (ruleMap[code]) {
      rules[ruleMap[code]] = Number(vals[r][2]) || 0;
    } else if (/^\d{5}$/.test(code)) {
      adminHoursTable[code] = Number(vals[r][3]) || 160;
    }
  }
  return { employees: employees, rules: rules, adminHoursTable: adminHoursTable };
}

function handleLogin_(empId, pin) {
  const cfg = readConfig_();
  const found = cfg.employees.find(function (u) {
    return u.id === String(empId).trim() && u.active;
  });
  if (!found) return { ok: false, error: '找不到此帳號' };
  if (String(found.pin) !== String(pin).trim()) return { ok: false, error: 'PIN 碼錯誤，請重新輸入' };
  return {
    ok: true,
    user: {
      id: found.id,
      name: found.name,
      title: found.title,
      role: found.role,
      maxOvertime: found.maxOvertime
    }
  };
}

function readMonthData_(ym) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(ym);
  if (!sh) throw new Error('找不到月份分頁：' + ym);
  const cfg = readConfig_();
  const staff = cfg.employees.filter(function (e) { return e.role !== '管理者'; }).slice(0, 3);

  const meta = sh.getRange('A1:N1').getValues()[0];
  const year = Number(meta[8]) || (Number(ym.slice(0, 3)) + ROC_OFFSET);
  const month = Number(meta[10]) || Number(ym.slice(3, 5));
  const adminHours = Number(meta[12]) || (cfg.adminHoursTable[ym] || 160);
  const daysInMonth = new Date(year, month, 0).getDate();

  const rows = sh.getRange(5, 1, daysInMonth, 14).getDisplayValues();
  const days = [];
  for (let i = 0; i < daysInMonth; i++) {
    const r = rows[i];
    days.push({
      day: i + 1,
      weekday: r[1] || ['日', '一', '二', '三', '四', '五', '六'][new Date(year, month - 1, i + 1).getDay()],
      shifts: [r[2].trim(), r[3].trim(), r[4].trim()],
      reqOff: [r[7].trim(), r[8].trim(), r[9].trim()],
      reqOn: [r[10].trim(), r[11].trim(), r[12].trim()],
      note: r[13].trim()
    });
  }
  return {
    ym: ym,
    year: year,
    month: month,
    daysInMonth: daysInMonth,
    adminHours: adminHours,
    employees: staff,
    rules: cfg.rules,
    days: days
  };
}

/* =========================================================
 * 4. 寫入資料與雙歷程紀錄（編輯歷史 ＋ 提出需求歷史）
 * ========================================================= */
function nowStr_() {
  return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss');
}

function appendEditLog_(ym, operator, actionType, targetDate, affected, beforeVal, afterVal, note) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_LOG);
  const id = 'LOG-' + Utilities.formatDate(new Date(), 'Asia/Taipei', 'MMddHHmmss');
  sh.appendRow([id, nowStr_(), ym, operator, actionType, targetDate, affected, beforeVal, afterVal, note || '']);
}

function appendRequestLog_(ym, empName, actionType, targetDate, reqType, note, status) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_REQ);
  const id = 'REQ-' + Utilities.formatDate(new Date(), 'Asia/Taipei', 'MMddHHmmss');
  sh.appendRow([id, nowStr_(), ym, empName, actionType, targetDate, reqType, note || '', status || '已提交']);
}

function handleUpdateCell_(body) {
  const ym = body.ym;
  const day = Number(body.day);
  const empIndex = Number(body.empIndex); // 0, 1, 2
  const newVal = String(body.value || '').trim();
  const note = body.note;
  const operator = body.operator || '網頁使用者';

  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ym);
  if (!sh) return { ok: false, error: '找不到月份分頁：' + ym };

  const row = 4 + day;
  const col = 3 + empIndex;
  const empName = sh.getRange(4, col).getDisplayValue();
  const oldVal = sh.getRange(row, col).getDisplayValue().trim();

  if (oldVal !== newVal) {
    sh.getRange(row, col).setValue(newVal);
    appendEditLog_(
      ym,
      operator,
      '手動修改班表',
      ym.slice(0, 3) + '/' + ym.slice(3, 5) + '/' + ('0' + day).slice(-2),
      empName,
      oldVal || '上班(空白)',
      newVal || '上班(空白)',
      body.reason || '手機網頁直接修改'
    );
  }
  if (typeof note === 'string') {
    const oldNote = sh.getRange(row, 14).getDisplayValue().trim();
    if (oldNote !== note.trim()) {
      sh.getRange(row, 14).setValue(note.trim());
      appendEditLog_(
        ym,
        operator,
        '修改備註',
        ym.slice(0, 3) + '/' + ym.slice(3, 5) + '/' + ('0' + day).slice(-2),
        '備註欄',
        oldNote || '(空)',
        note.trim() || '(空)',
        '更新當日備註'
      );
    }
  }
  return { ok: true, data: readMonthData_(ym) };
}

function handleSaveRequests_(body) {
  const ym = body.ym;
  const empIndex = Number(body.empIndex);
  const operator = body.operator || '網頁使用者';
  const reqOffArr = body.reqOff || []; // length daysInMonth
  const reqOnArr = body.reqOn || [];
  const notesMap = body.notesMap || {};
  const reason = body.reason || '';

  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ym);
  if (!sh) return { ok: false, error: '找不到月份分頁：' + ym };
  const data = readMonthData_(ym);
  const empName = data.employees[empIndex].name;
  const daysInMonth = data.daysInMonth;

  const offCol = 8 + empIndex; // H, I, J
  const onCol = 11 + empIndex; // K, L, M

  const offColVals = [];
  const onColVals = [];
  const changedOff = [];
  const changedOn = [];
  const cleared = [];

  for (let i = 0; i < daysInMonth; i++) {
    const d = i + 1;
    const oldOff = data.days[i].reqOff[empIndex];
    const oldOn = data.days[i].reqOn[empIndex];
    const newOff = String(reqOffArr[i] || '').trim();
    const newOn = String(reqOnArr[i] || '').trim();
    offColVals.push([newOff]);
    onColVals.push([newOn]);

    const dateTag = ym.slice(0, 3) + '/' + ym.slice(3, 5) + '/' + ('0' + d).slice(-2);
    if (newOff !== oldOff) {
      if (newOff) changedOff.push(dateTag + '(' + newOff + ')');
      else if (oldOff) cleared.push(dateTag + '(取消休:' + oldOff + ')');
    }
    if (newOn !== oldOn) {
      if (newOn) changedOn.push(dateTag + '(需上班)');
      else if (oldOn) cleared.push(dateTag + '(取消需上班)');
    }
    if (notesMap[String(d)] !== undefined) {
      sh.getRange(4 + d, 14).setValue(String(notesMap[String(d)]).trim());
    }
  }

  sh.getRange(5, offCol, daysInMonth, 1).setValues(offColVals);
  sh.getRange(5, onCol, daysInMonth, 1).setValues(onColVals);

  if (changedOff.length > 0) {
    appendRequestLog_(ym, empName, '提出排休需求', changedOff.join(', '), '不可上班／想排休', reason, '待排班');
  }
  if (changedOn.length > 0) {
    appendRequestLog_(ym, empName, '提出上班需求', changedOn.join(', '), '需要上班／想上班', reason, '待排班');
  }
  if (cleared.length > 0) {
    appendRequestLog_(ym, empName, '取消／調整需求', cleared.join(', '), '清除原需求', reason, '已取消');
  }
  if (changedOff.length || changedOn.length || cleared.length) {
    const summary = [].concat(changedOff, changedOn, cleared).join('、');
    appendEditLog_(ym, operator, '提交排班需求', '多日', empName, '-', summary, reason || '由手機網站提交需求');
  }

  return { ok: true, data: readMonthData_(ym) };
}

function handleSaveSchedule_(body) {
  const ym = body.ym;
  const shiftsMatrix = body.shiftsMatrix; // [daysInMonth][3]
  const operator = body.operator || '網頁使用者';
  const actionType = body.actionType || '套用排班表';
  const note = body.note || '';

  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ym);
  if (!sh) return { ok: false, error: '找不到月份分頁：' + ym };
  const prev = readMonthData_(ym);
  const daysInMonth = prev.daysInMonth;

  let diffCount = 0;
  for (let i = 0; i < daysInMonth; i++) {
    for (let e = 0; e < 3; e++) {
      if ((prev.days[i].shifts[e] || '') !== (shiftsMatrix[i][e] || '')) diffCount++;
    }
  }
  sh.getRange(5, 3, daysInMonth, 3).setValues(shiftsMatrix);
  appendEditLog_(
    ym,
    operator,
    actionType,
    '全月(1~' + daysInMonth + '日)',
    '全體(3人)',
    '共異動 ' + diffCount + ' 格',
    '已寫入最新班表',
    note
  );
  return { ok: true, diffCount: diffCount, data: readMonthData_(ym) };
}

function handleUpdateMonthSettings_(body) {
  const ym = body.ym;
  const operator = body.operator || '管理者';
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(ym);
  const cfgSh = ss.getSheetByName(SHEET_CFG);

  if (body.adminHours !== undefined && sh) {
    const oldH = sh.getRange('M1').getValue();
    const newH = Number(body.adminHours);
    if (oldH !== newH) {
      sh.getRange('M1').setValue(newH);
      appendEditLog_(ym, operator, '變更行政時數', '全月', '行政上班時數', String(oldH), String(newH), '更新當月政府公告行政上班時數');
    }
  }
  if (Array.isArray(body.maxOvertimes) && cfgSh) {
    for (let e = 0; e < 3; e++) {
      const oldOt = cfgSh.getRange(2 + e, 4).getValue();
      const newOt = Number(body.maxOvertimes[e]);
      if (!isNaN(newOt) && oldOt !== newOt) {
        const empName = cfgSh.getRange(2 + e, 2).getDisplayValue();
        cfgSh.getRange(2 + e, 4).setValue(newOt);
        appendEditLog_(ym, operator, '變更可報加班時數', '全月', empName, String(oldOt), String(newOt), '更新可報加班時數上限');
      }
    }
  }
  return { ok: true, data: readMonthData_(ym) };
}

function readEditLogs_(ymFilter) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_LOG);
  if (!sh) return [];
  const vals = sh.getDataRange().getDisplayValues();
  const list = [];
  for (let r = vals.length - 1; r >= 1; r--) {
    if (!vals[r][0]) continue;
    if (ymFilter && vals[r][2] !== ymFilter) continue;
    list.push({
      id: vals[r][0], time: vals[r][1], ym: vals[r][2], operator: vals[r][3],
      actionType: vals[r][4], targetDate: vals[r][5], affected: vals[r][6],
      beforeVal: vals[r][7], afterVal: vals[r][8], note: vals[r][9]
    });
  }
  return list;
}

function readRequestLogs_(ymFilter) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_REQ);
  if (!sh) return [];
  const vals = sh.getDataRange().getDisplayValues();
  const list = [];
  for (let r = vals.length - 1; r >= 1; r--) {
    if (!vals[r][0]) continue;
    if (ymFilter && vals[r][2] !== ymFilter) continue;
    list.push({
      id: vals[r][0], time: vals[r][1], ym: vals[r][2], empName: vals[r][3],
      actionType: vals[r][4], targetDate: vals[r][5], reqType: vals[r][6],
      note: vals[r][7], status: vals[r][8]
    });
  }
  return list;
}

/* =========================================================
 * 5. 建立新月份分頁（複製結構與公式）
 * ========================================================= */
function createMonthSheet_(ym, operator) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const existing = listMonthSheets_();
  const tpl = ss.getSheetByName(existing[0] || '11601');
  const newSh = tpl.copyTo(ss).setName(ym);
  ss.setActiveSheet(newSh);
  ss.moveActiveSheet(1);

  const rocYear = Number(ym.slice(0, 3));
  const year = rocYear + ROC_OFFSET;
  const month = Number(ym.slice(3, 5));
  const daysInMonth = new Date(year, month, 0).getDate();
  const cfg = readConfig_();
  const adminHours = cfg.adminHoursTable[ym] || calcDefaultAdminHours_(year, month);

  newSh.getRange('A1').setValue('火調三劍客 ' + rocYear + '年' + ('0' + month).slice(-2) + '月份 排班與輪休表');
  newSh.getRange('I1').setValue(year);
  newSh.getRange('K1').setValue(month);
  newSh.getRange('M1').setValue(adminHours);

  // 重設日期 1..31 與清空班表/需求/備註
  const dayCol = [];
  const clearShifts = [];
  const clearReqs = [];
  for (let d = 1; d <= 31; d++) {
    dayCol.push([d <= daysInMonth ? d : '']);
    clearShifts.push(['', '', '']);
    clearReqs.push(['', '', '', '', '', '', '']);
  }
  newSh.getRange('A5:A35').setValues(dayCol);
  newSh.getRange('C5:E35').setValues(clearShifts);
  newSh.getRange('H5:N35').setValues(clearReqs);

  // 預設填入標準 2 休 2 上輪值，確保初始即符合每日 >= 1 人上班
  const phases = [0, 2, 1];
  const initShifts = [];
  for (let i = 0; i < daysInMonth; i++) {
    initShifts.push(phases.map(function (p) {
      const m = (i + p) % 4;
      return (m === 0 || m === 1) ? '○' : '';
    }));
  }
  newSh.getRange(5, 3, daysInMonth, 3).setValues(initShifts);

  appendEditLog_(ym, operator || '系統', '建立新月份班表', '全月(1~' + daysInMonth + '日)', '全體(3人)', '-', '已建立並帶入2休2上基準班', '行政時數預設 ' + adminHours + ' 小時');
  return newSh;
}

function calcDefaultAdminHours_(year, month) {
  const days = new Date(year, month, 0).getDate();
  let weekdays = 0;
  for (let d = 1; d <= days; d++) {
    const dow = new Date(year, month - 1, d).getDay();
    if (dow !== 0 && dow !== 6) weekdays++;
  }
  return weekdays * 8;
}

/* =========================================================
 * 6. 自動排假約束求解器（與網頁端 scheduler.js 同源邏輯）
 * ========================================================= */
function executeAutoScheduleForMonth_(ym, opts) {
  const data = readMonthData_(ym);
  const solved = solveAutoSchedule_(data, opts || {});
  if (!solved.ok) return solved;

  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ym);
  sh.getRange(5, 3, data.daysInMonth, 3).setValues(solved.shiftsMatrix);

  const quotaLabel = (opts && opts.includeBasicLeaves === false) ? '純2休2上＋組員需求' : '含基本假別(休/補/○)';
  appendEditLog_(
    ym,
    (opts && opts.operator) || '自動排假引擎',
    '執行自動排假',
    '全月(1~' + data.daysInMonth + '日)',
    '全體(3人)',
    '原班表',
    '自動排假完成',
    solved.modeLabel + '｜' + quotaLabel + '｜' + solved.summaryLine
  );

  return {
    ok: true,
    modeLabel: solved.modeLabel,
    shiftsMatrix: solved.shiftsMatrix,
    summaryText: solved.summaryText,
    warnings: solved.warnings,
    data: readMonthData_(ym)
  };
}

function shuffleArrGas_(arr) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function solveAutoSchedule_(data, opts) {
  const N = data.daysInMonth;
  const days = data.days;
  const employees = data.employees;
  const rules = data.rules || {};
  const targetWork = rules.targetWorkDays || 15;
  const adminHours = data.adminHours || 160;
  const isRandom = (opts && opts.mode === 'random');
  const includeBasic = opts.includeBasicLeaves !== false;
  const basicAnnual = opts.basicAnnual !== undefined ? Number(opts.basicAnnual) : 1;
  const basicComp = opts.basicComp !== undefined ? Number(opts.basicComp) : 1;
  const basicExtraOff = opts.basicExtraOff !== undefined ? Number(opts.basicExtraOff) : 1;

  // 1. 檢查硬衝突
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
        conflicts.push('第 ' + (d + 1) + ' 日：' + employees[e].name + ' 同時填寫不可上班與需要上班');
      }
      if (offVal) {
        mustOff[d][e] = true;
        reqLeaveSym[d][e] = (offVal === '休' || offVal === '補' || offVal === '公' || offVal === '○') ? offVal : '○';
        offCount++;
      }
      if (onVal) {
        mustOn[d][e] = true;
      }
    }
    if (offCount === 3) {
      conflicts.push('第 ' + (d + 1) + ' 日：3 位組員皆填寫不可上班，違反每日至少 1 人上班規定！');
    }
  }
  if (conflicts.length > 0) {
    return { ok: false, error: conflicts.join('\n') };
  }

  const startIdx = (opts && opts.startEmpIndex === -1)
    ? ((data.month || 1) - 1) % 3
    : Math.max(0, Math.min(2, Number(opts && opts.startEmpIndex) || 0));
  const rotOrder = [startIdx, (startIdx + 1) % 3, (startIdx + 2) % 3];

  const allPhaseSets = [
    [0, 2, 1], [0, 1, 2], [2, 0, 1], [2, 1, 0], [1, 0, 2], [1, 2, 0],
    [0, 2, 3], [0, 3, 2], [3, 0, 1], [1, 3, 0], [2, 3, 1], [3, 2, 0]
  ];
  const preferredRRPhase = [0, 0, 0];
  preferredRRPhase[rotOrder[0]] = 2;
  preferredRRPhase[rotOrder[1]] = 1;
  preferredRRPhase[rotOrder[2]] = 0;

  const phaseSets = isRandom
    ? shuffleArrGas_(allPhaseSets)
    : [preferredRRPhase].concat(allPhaseSets.filter(function (p) { return p.join(',') !== preferredRRPhase.join(','); }));

  const candidates = [];

  for (let pIdx = 0; pIdx < phaseSets.length; pIdx++) {
    const phases = phaseSets[pIdx];
    const dp = Array.from({ length: N + 1 }, function () { return new Array(64).fill(1e15); });
    const prevState = Array.from({ length: N + 1 }, function () { return new Array(64).fill(-1); });
    const prevMask = Array.from({ length: N + 1 }, function () { return new Array(64).fill(-1); });
    dp[0][63] = 0;

    for (let d = 0; d < N; d++) {
      const maskNoise = isRandom ? [0, Math.random() * 3.5, Math.random() * 3.5, Math.random() * 3.5, Math.random() * 3.5, Math.random() * 3.5, Math.random() * 3.5, Math.random() * 3.5] : null;
      for (let st = 0; st < 64; st++) {
        const curCost = dp[d][st];
        if (curCost >= 1e14) continue;
        const sArr = [st & 3, (st >> 2) & 3, (st >> 4) & 3];

        for (let mask = 1; mask <= 7; mask++) {
          let ok = true;
          let stepCost = maskNoise ? maskNoise[mask] : 0;
          const nextS = [0, 0, 0];

          for (let e = 0; e < 3; e++) {
            const works = ((mask >> e) & 1) === 1;
            if (works && mustOff[d][e]) { ok = false; break; }
            if (!works && mustOn[d][e]) { ok = false; break; }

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
                nextS[e] = (prev === 0) ? 1 : 0;
              }
            } else {
              nextS[e] = (prev === 2 || prev === 3) ? 3 : 2;
            }
            const prefWork = (((d + phases[e]) % 4) >= 2);
            if (works !== prefWork) stepCost += isRandom ? 1.8 : 3;
          }
          if (!ok) continue;

          const cnt = ((mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1));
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
      let penalty = dp[N][st];
      for (let e = 0; e < 3; e++) {
        if (((st >> (e * 2)) & 3) === 2) penalty += 25;
      }
      if (penalty < endCost) {
        endCost = penalty;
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
    const spread = Math.max.apply(null, wDays) - Math.min.apply(null, wDays);
    const devTarget = wDays.reduce(function (acc, w) { return acc + Math.pow(w - targetWork, 2); }, 0);
    const rrBonus = (!isRandom && pIdx === 0) ? -25 : 0;
    const totalScore = endCost + spread * 40 + devTarget * 15 + rrBonus;
    candidates.push({ masks: masks, totalScore: totalScore });
  }

  if (candidates.length === 0) {
    return { ok: false, error: '在目前的需求條件下無法找到可行班表，請檢查需求是否過於集中。' };
  }

  candidates.sort(function (a, b) { return a.totalScore - b.totalScore; });
  let bestSolution;
  if (isRandom) {
    const minScore = candidates[0].totalScore;
    const pool = candidates.filter(function (c) { return c.totalScore <= minScore + 80; });
    bestSolution = pool[Math.floor(Math.random() * pool.length)].masks;
  } else {
    bestSolution = candidates[0].masks;
  }

  // 3. 轉換成班表符號矩陣
  const matrix = [];
  for (let d = 0; d < N; d++) {
    const row = ['', '', ''];
    for (let e = 0; e < 3; e++) {
      const works = ((bestSolution[d] >> e) & 1) === 1;
      row[e] = works ? '' : (mustOff[d][e] ? reqLeaveSym[d][e] : '○');
    }
    matrix.push(row);
  }

  // 4. 階段 2：依模式填入基本假別（亂數填空 vs 輪流填空）
  if (includeBasic) {
    const quotas = [
      { sym: '補', count: basicComp },
      { sym: '休', count: basicAnnual },
      { sym: '○', count: basicExtraOff }
    ];

    const getLegalDays = function (e, sym) {
      const list = [];
      for (let d = 0; d < N; d++) {
        if (matrix[d][e] !== '' || mustOn[d][e]) continue;
        const staffCnt = (matrix[d][0] === '' ? 1 : 0) + (matrix[d][1] === '' ? 1 : 0) + (matrix[d][2] === '' ? 1 : 0);
        if (staffCnt < 2) continue;
        const prevOff = (d === 0) || (matrix[d - 1][e] !== '');
        const nextOff = (d === N - 1) || (matrix[d + 1][e] !== '');
        if (!prevOff && !nextOff) continue;
        const sim = calcEmployeeHours_(matrix, e, employees[e].maxOvertime, adminHours, rules, d, sym);
        if (sim.remainingAfter12 < -12) continue;
        let adjOffLen = 0;
        for (let k = d - 1; k >= 0 && matrix[k][e] !== ''; k--) adjOffLen++;
        for (let k = d + 1; k < N && matrix[k][e] !== ''; k++) adjOffLen++;
        list.push({ day: d, adjOffLen: adjOffLen });
      }
      return list;
    };

    const pendingByEmp = [[], [], []];
    for (let q = 0; q < quotas.length; q++) {
      const sym = quotas[q].sym;
      const targetNeed = quotas[q].count;
      if (targetNeed <= 0) continue;
      for (let e = 0; e < 3; e++) {
        let already = 0;
        if (sym !== '○') {
          for (let d = 0; d < N; d++) {
            if (matrix[d][e] === sym) already++;
          }
        }
        const need = Math.max(0, targetNeed - already);
        for (let k = 0; k < need; k++) pendingByEmp[e].push(sym);
      }
    }

    if (isRandom) {
      const allTasks = [];
      for (let e = 0; e < 3; e++) {
        for (let k = 0; k < pendingByEmp[e].length; k++) allTasks.push({ e: e, sym: pendingByEmp[e][k] });
      }
      const shuffled = shuffleArrGas_(allTasks);
      for (let t = 0; t < shuffled.length; t++) {
        const task = shuffled[t];
        const cands = getLegalDays(task.e, task.sym);
        if (!cands.length) continue;
        const minAdj = Math.min.apply(null, cands.map(function (c) { return c.adjOffLen; }));
        const pool = cands.filter(function (c) { return c.adjOffLen <= minAdj + 2; });
        const picked = pool[Math.floor(Math.random() * pool.length)];
        matrix[picked.day][task.e] = task.sym;
      }
    } else {
      const maxRounds = Math.max(pendingByEmp[0].length, pendingByEmp[1].length, pendingByEmp[2].length);
      let dayCursor = 0;
      const stepStride = Math.max(2, Math.floor(N / Math.max(3, maxRounds * 3)));
      for (let r = 0; r < maxRounds; r++) {
        for (let oi = 0; oi < rotOrder.length; oi++) {
          const e = rotOrder[oi];
          const sym = pendingByEmp[e][r];
          if (!sym) continue;
          const cands = getLegalDays(e, sym);
          if (!cands.length) continue;
          let picked = null;
          for (let ci = 0; ci < cands.length; ci++) {
            if (cands[ci].day >= dayCursor) { picked = cands[ci]; break; }
          }
          if (!picked) {
            cands.sort(function (a, b) { return (a.adjOffLen - b.adjOffLen) || (a.day - b.day); });
            picked = cands[0];
          }
          matrix[picked.day][e] = sym;
          dayCursor = (picked.day + stepStride) % N;
        }
      }
    }
  }

  // 5. 產出檢核與摘要
  const simDays = days.map(function (dayObj, idx) {
    return {
      day: dayObj.day,
      weekday: dayObj.weekday,
      shifts: matrix[idx],
      reqOff: dayObj.reqOff,
      reqOn: dayObj.reqOn,
      note: dayObj.note
    };
  });
  const report = validateScheduleRules_(simDays, employees, adminHours, rules);
  const modeLabel = isRandom
    ? '亂數填空'
    : ('輪流填空（' + employees[rotOrder[0]].name + '→' + employees[rotOrder[1]].name + '→' + employees[rotOrder[2]].name + '）');
  return {
    ok: true,
    modeLabel: modeLabel,
    shiftsMatrix: matrix,
    warnings: report.warnings,
    summaryText: report.summaryText,
    summaryLine: report.summaryLine
  };
}

function calcEmployeeHours_(matrix, e, maxOvertime, adminHours, rules, overrideDay, overrideSym) {
  let work = 0, comp = 0, annual = 0, official = 0, rot = 0;
  for (let d = 0; d < matrix.length; d++) {
    const v = (d === overrideDay) ? overrideSym : matrix[d][e];
    if (!v) work++;
    else if (v.indexOf('補') === 0) comp++;
    else if (v.indexOf('休') === 0) annual++;
    else if (v.indexOf('公') === 0) official++;
    else rot++;
  }
  const total = work * (rules.workHours || 22) + comp * (rules.compHours || 12) + annual * (rules.annualHours || 8) + official * (rules.officialHours || 8);
  const excess = total - adminHours;
  const afterOt = excess - maxOvertime;
  const remainingAfter12 = afterOt - 12;
  return { work: work, rot: rot, comp: comp, annual: annual, official: official, total: total, excess: excess, afterOt: afterOt, remainingAfter12: remainingAfter12 };
}

function validateScheduleRules_(days, employees, adminHours, rules) {
  const N = days.length;
  const warnings = [];
  const lines = [];
  const matrix = days.map(function (d) { return d.shifts; });

  for (let d = 0; d < N; d++) {
    const cnt = days[d].shifts.filter(function (s) { return !s; }).length;
    if (cnt < 1) warnings.push('第 ' + (d + 1) + ' 日無人上班！');
  }

  for (let e = 0; e < 3; e++) {
    let cw = 0, co = 0;
    let cwForced = false;
    for (let d = 0; d < N; d++) {
      const works = !days[d].shifts[e];
      if (works) {
        if (co === 1 && d > 1) {
          const forced = !!(days[d].reqOn[e] || days[d - 1].reqOff[e]);
          if (!forced) warnings.push(employees[e].name + ' 第 ' + d + ' 日僅單日休假（未滿 2 天）');
        }
        co = 0;
        cw++;
        if (days[d].reqOn[e]) cwForced = true;
        if (cw > 2 && !cwForced) {
          warnings.push(employees[e].name + ' 至第 ' + (d + 1) + ' 日連續上班 ' + cw + ' 天');
        }
      } else {
        cw = 0;
        cwForced = false;
        co++;
      }
    }
    const st = calcEmployeeHours_(matrix, e, employees[e].maxOvertime, adminHours, rules, -1, '');
    if (st.remainingAfter12 < -12) {
      warnings.push(employees[e].name + ' 剩餘時數(已扣12)為 ' + st.remainingAfter12 + '，低於 -12！');
    }
    lines.push(employees[e].name + '：上班' + st.work + '天｜補' + st.comp + '｜休' + st.annual + '｜公' + st.official + '｜多餘' + st.excess + 'h｜扣加班結餘' + st.afterOt + 'h');
  }

  const summaryText = lines.join('\n') + (warnings.length ? '\n\n⚠️ 注意事項：\n' + warnings.join('\n') : '\n\n✅ 全部規則檢核通過！');
  return {
    warnings: warnings,
    summaryText: summaryText,
    summaryLine: lines.map(function (l) { return l.split('｜').slice(0, 2).join('/'); }).join('；')
  };
}
