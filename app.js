// ============================================================
//  AK ROUTINE FOLLOWER — app.js
//  SQLite (sql.js WASM) + localStorage + 6 themes
// ============================================================
'use strict';

const LS_DB    = 'ak_sqlite_db';
const LS_UID   = 'ak_current_uid';
const LS_THEME = 'ak_theme';

const ICONS      = ['🌅','🏃','🧘','💪','📚','✍️','🎵','🍎','💧','☕','🚿','🛏️','🧹','🐕','🧠','💊','🎨','🌿','🏋️','🚴','🤸','🧗','🎯','📝','💻','🌙','⭐','🔥','💰','🙏'];
const COLORS     = ['#7c5cfc','#fc5c7d','#56ccf2','#4ade80','#fbbf24','#f97316','#e879f9','#06b6d4','#84cc16','#f43f5e'];
const DAYS_SHORT = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const AVATARS    = ['😊','😎','🤩','🥳','😇','🤓','🦸','🦹','🧙','🧝','🐱','🐶','🐸','🦊','🐧','🦁','🐻','🐼','🦄','🐯','🌟','🔥','💎','🎭','🎪','🌈','🚀','⚡','🌺','🎸'];

const THEMES = [
  { id: 'midnight', name: 'Midnight', metaColor: '#0a0a14' },
  { id: 'ocean',    name: 'Ocean',    metaColor: '#050f1a'  },
  { id: 'forest',   name: 'Forest',   metaColor: '#061210'  },
  { id: 'sunset',   name: 'Sunset',   metaColor: '#120a00'  },
  { id: 'rose',     name: 'Rose',     metaColor: '#140a10'  },
  { id: 'arctic',   name: 'Arctic',   metaColor: '#f0f4f8'  },
];

let SQL = null, sqlDB = null;
let currentUid = null;
let selectedDay = new Date();
let currentWeekOffset = 0;
let selectedIcon = '🌅', selectedColor = '#7c5cfc';
let selectedDays = [0,1,2,3,4,5,6];
let pendingDeleteId = null;
let deferredInstallPrompt = null;
let currentTheme = 'midnight';

// ══════════════════════════════════════════════════════════
//  BOOT
// ══════════════════════════════════════════════════════════
window.addEventListener('load', async () => {
  // Apply saved theme immediately before anything renders
  const savedTheme = localStorage.getItem(LS_THEME) || 'midnight';
  applyTheme(savedTheme, false);

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); deferredInstallPrompt = e;
  });

  buildIconGrid(); buildColorGrid(); buildDaysPicker();

  try {
    SQL = await initSqlJs({
      locateFile: f => `https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.2/${f}`
    });
    openOrCreateDB();
    runMigrations();
    persistDB();

    currentUid = parseInt(localStorage.getItem(LS_UID)) || null;
    if (currentUid && userExists(currentUid)) {
      showApp();
    } else {
      currentUid = null;
      showScreen('screen-login');
    }
    setTimeout(showInstallBanner, 2000);
  } catch (err) {
    document.querySelector('.loading-sub').textContent = '❌ DB init failed';
    console.error(err);
  }
});

// ══════════════════════════════════════════════════════════
//  THEMES
// ══════════════════════════════════════════════════════════
function applyTheme(themeId, animate = true) {
  const valid = THEMES.find(t => t.id === themeId);
  if (!valid) return;
  currentTheme = themeId;
  localStorage.setItem(LS_THEME, themeId);

  // Swap body class
  const body = document.body;
  THEMES.forEach(t => body.classList.remove('theme-' + t.id));
  body.classList.add('theme-' + themeId);

  // Update meta theme-color for browser chrome
  const mc = document.getElementById('meta-theme-color');
  if (mc) mc.setAttribute('content', valid.metaColor);

  // Highlight active swatch
  document.querySelectorAll('.theme-swatch').forEach(s => {
    s.classList.toggle('active', s.dataset.theme === themeId);
  });
}

window.openThemePicker = function() {
  buildThemeGrid();
  openModal('modal-theme');
};

function buildThemeGrid() {
  const grid = document.getElementById('theme-grid'); if (!grid) return;
  grid.innerHTML = '';
  THEMES.forEach(t => {
    const sw = document.createElement('div');
    sw.className = `theme-swatch ts-${t.id}${t.id === currentTheme ? ' active' : ''}`;
    sw.dataset.theme = t.id;
    sw.innerHTML = `
      <div class="theme-swatch-bg">
        <div class="theme-swatch-dot"></div>
        <div class="theme-swatch-bars">
          <span></span><span></span><span></span>
        </div>
      </div>
      <div class="theme-swatch-label">${t.name}</div>
    `;
    sw.onclick = () => {
      applyTheme(t.id);
      showToast('🎨 Theme: ' + t.name);
      // Update all swatch active states
      grid.querySelectorAll('.theme-swatch').forEach(s => s.classList.toggle('active', s.dataset.theme === t.id));
    };
    grid.appendChild(sw);
  });
}

// ══════════════════════════════════════════════════════════
//  DATABASE
// ══════════════════════════════════════════════════════════
function openOrCreateDB() {
  const saved = localStorage.getItem(LS_DB);
  sqlDB = saved ? new SQL.Database(base64ToUint8(saved)) : new SQL.Database();
}

function runMigrations() {
  sqlDB.run(`
    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      email         TEXT    UNIQUE NOT NULL,
      name          TEXT    NOT NULL DEFAULT 'Alok',
      avatar        TEXT    DEFAULT '😊',
      notifications INTEGER DEFAULT 0,
      created_at    TEXT    DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS routines (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER NOT NULL REFERENCES users(id),
      name       TEXT    NOT NULL,
      icon       TEXT    DEFAULT '🌅',
      color      TEXT    DEFAULT '#7c5cfc',
      time       TEXT    DEFAULT '',
      days       TEXT    DEFAULT '0,1,2,3,4,5,6',
      notify     INTEGER DEFAULT 1,
      created_at TEXT    DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS completions (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER NOT NULL REFERENCES users(id),
      routine_id INTEGER NOT NULL REFERENCES routines(id),
      date       TEXT    NOT NULL,
      UNIQUE(user_id, routine_id, date)
    );
    CREATE INDEX IF NOT EXISTS idx_r_user ON routines(user_id);
    CREATE INDEX IF NOT EXISTS idx_c_user ON completions(user_id, date);
  `);
}

function persistDB() {
  if (!sqlDB) return;
  localStorage.setItem(LS_DB, uint8ToBase64(sqlDB.export()));
  updateDbSize();
}

function updateDbSize() {
  const raw = localStorage.getItem(LS_DB) || '';
  const bytes = Math.round(raw.length * 0.75);
  const el = document.getElementById('db-size');
  if (el) el.textContent = bytes > 1024 ? (bytes/1024).toFixed(1)+' KB' : bytes+' B';
}

function uint8ToBase64(u8) {
  let bin = ''; for (let i = 0; i < u8.byteLength; i++) bin += String.fromCharCode(u8[i]);
  return btoa(bin);
}
function base64ToUint8(b64) {
  const bin = atob(b64), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

// ── Query helpers ──
function dbQuery(sql, params = []) {
  const r = sqlDB.exec(sql, params);
  if (!r.length) return [];
  return r[0].values.map(row => { const o = {}; r[0].columns.forEach((c,i) => o[c] = row[i]); return o; });
}
function dbRun(sql, params = []) { sqlDB.run(sql, params); persistDB(); }
function dbGet(sql, params = []) { const r = dbQuery(sql, params); return r.length ? r[0] : null; }

// ══════════════════════════════════════════════════════════
//  AUTH
// ══════════════════════════════════════════════════════════
function userExists(uid) { return !!dbGet('SELECT id FROM users WHERE id = ?', [uid]); }

window.handleLogin = function() {
  const email = document.getElementById('login-email').value.trim();
  const name  = document.getElementById('login-name').value.trim();
  if (!email || !email.includes('@')) { showToast('⚠️ Enter a valid email'); return; }
  const btn = document.getElementById('login-btn'); btn.disabled = true;
  setLoginStatus('Saving…', false);
  try {
    dbRun('INSERT OR IGNORE INTO users (email, name) VALUES (?, ?)', [email, name || 'Alok']);
    if (name) dbRun('UPDATE users SET name = ? WHERE email = ?', [name, email]);
    const u = dbGet('SELECT id FROM users WHERE email = ?', [email]);
    currentUid = u.id;
    localStorage.setItem(LS_UID, currentUid);
    setLoginStatus('', false);
    showApp();
  } catch (e) {
    setLoginStatus('❌ ' + e.message, true);
  } finally { btn.disabled = false; }
};

function setLoginStatus(msg, err) {
  const el = document.getElementById('login-status');
  if (el) { el.textContent = msg; el.style.color = err ? '#fc5c7d' : '#4ade80'; }
}

window.logout = function() {
  currentUid = null;
  localStorage.removeItem(LS_UID);
  closeModal('modal-profile');
  showScreen('screen-login');
  document.getElementById('login-email').value = '';
  document.getElementById('login-name').value  = '';
};

// ══════════════════════════════════════════════════════════
//  SHOW APP
// ══════════════════════════════════════════════════════════
function showApp() {
  showScreen('screen-app');
  selectedDay = new Date();
  updateHeaderDate(); updateGreeting();
  renderWeekStrip(); renderTodayRoutines();
  renderRoutineList(); renderProgressCharts();
  updateUserUI(); computeStreak();
  const tog = document.getElementById('notif-toggle');
  const u = getUser(); if (tog && u) tog.checked = !!u.notifications;
  setTimeout(() => {
    const h = new Date().getHours();
    const g = h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
    showNotifPopup('🎯', `Good ${g}, ${firstName()}!`, 'Ready to crush your routines today?');
  }, 700);
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  const el = document.getElementById(id); if (el) el.classList.add('active');
}

function getUser() { return currentUid ? dbGet('SELECT * FROM users WHERE id = ?', [currentUid]) : null; }
function firstName() { const u = getUser(); return u ? (u.name||'Alok').split(' ')[0] : 'Alok'; }

function updateUserUI() {
  const u = getUser(); if (!u) return;
  const av = u.avatar || '😊';
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('user-avatar', av); set('profile-avatar-lg', av);
  const ni = document.getElementById('profile-name-input'); if (ni) ni.value = u.name || '';
  set('profile-email-display', '✉️ ' + u.email);
  set('profile-joined', '📅 Joined ' + u.created_at);
  const tog = document.getElementById('notif-toggle'); if (tog) tog.checked = !!u.notifications;
  const rc = dbGet('SELECT COUNT(*) AS c FROM routines    WHERE user_id = ?', [currentUid]);
  const dc = dbGet('SELECT COUNT(*) AS c FROM completions WHERE user_id = ?', [currentUid]);
  set('stat-total', rc ? rc.c : 0);
  set('stat-done',  dc ? dc.c : 0);
  set('stat-streak', computeStreak());
  updateDbSize();
}

function updateHeaderDate() {
  const el = document.getElementById('header-date');
  if (el) el.textContent = new Date().toLocaleDateString('en-IN', { weekday:'short', month:'short', day:'numeric' });
}
function updateGreeting() {
  const h = new Date().getHours();
  const g = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const el = document.getElementById('greeting-text');
  if (el) el.textContent = `${g}, ${firstName()}! 👋`;
  const dl = document.getElementById('today-day-label');
  if (dl) dl.textContent = new Date().toLocaleDateString('en-IN', { weekday:'long', year:'numeric', month:'long', day:'numeric' });
}

// ══════════════════════════════════════════════════════════
//  PROFILE EDITING
// ══════════════════════════════════════════════════════════
window.saveProfileName = function() {
  const v = document.getElementById('profile-name-input').value.trim();
  if (!v) { showToast('⚠️ Name cannot be empty'); return; }
  dbRun('UPDATE users SET name = ? WHERE id = ?', [v, currentUid]);
  updateGreeting(); updateUserUI();
  showToast('✅ Name updated!');
  showNotifPopup('✏️', 'Profile Updated', `Name is now "${v}"`);
};

window.toggleNotifications = function(enabled) {
  if (enabled) {
    if ('Notification' in window && Notification.permission !== 'granted') {
      Notification.requestPermission().then(p => {
        if (p !== 'granted') { document.getElementById('notif-toggle').checked = false; showToast('⚠️ Allow notifications in browser settings'); return; }
        dbRun('UPDATE users SET notifications = 1 WHERE id = ?', [currentUid]);
        showToast('🔔 Reminders enabled!'); scheduleNotifications();
      }); return;
    }
    dbRun('UPDATE users SET notifications = 1 WHERE id = ?', [currentUid]);
    showToast('🔔 Reminders enabled!'); scheduleNotifications();
  } else {
    dbRun('UPDATE users SET notifications = 0 WHERE id = ?', [currentUid]);
    showToast('🔕 Reminders off');
  }
};

window.applyAvatar = function(av) {
  dbRun('UPDATE users SET avatar = ? WHERE id = ?', [av, currentUid]);
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('user-avatar', av); set('profile-avatar-lg', av);
  showToast('✅ Avatar updated!');
};

function scheduleNotifications() {
  const u = getUser(); if (!u || !u.notifications) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const now = new Date(), todayIdx = now.getDay();
  getUserRoutines().forEach(r => {
    if (!r.notify || !r.time) return;
    const days = r.days.split(',').map(Number);
    if (!days.includes(todayIdx)) return;
    const [h, m] = r.time.split(':').map(Number);
    const target = new Date(); target.setHours(h, m, 0, 0);
    const delay = target - now;
    if (delay > 0 && delay < 86400000) {
      setTimeout(() => { new Notification('AK Routine Follower', { body: `⏰ Time for: ${r.icon} ${r.name}`, tag: 'r'+r.id }); }, delay);
    }
  });
}

// ══════════════════════════════════════════════════════════
//  WEEK STRIP
// ══════════════════════════════════════════════════════════
function renderWeekStrip() {
  const strip = document.getElementById('week-strip'); if (!strip) return;
  strip.innerHTML = '';
  const today = new Date(), dow = today.getDay();
  const monday = new Date(today); monday.setDate(today.getDate() - ((dow+6)%7));
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday); d.setDate(monday.getDate() + i);
    const key = dateKey(d);
    const done = dbGet('SELECT COUNT(*) AS c FROM completions WHERE user_id = ? AND date = ?', [currentUid, key]);
    const chip = document.createElement('div');
    chip.className = 'day-chip' +
      (isToday(d) ? ' today-mark' : '') +
      (dateKey(d) === dateKey(selectedDay) ? ' active' : '') +
      (done && done.c > 0 ? ' has-done' : '');
    chip.innerHTML = `<div class="dc-name">${DAYS_SHORT[d.getDay()]}</div><div class="dc-num">${d.getDate()}</div><div class="dc-dot"></div>`;
    chip.onclick = () => { selectedDay = new Date(d); renderWeekStrip(); renderTodayRoutines(); };
    strip.appendChild(chip);
  }
}

// ══════════════════════════════════════════════════════════
//  TODAY ROUTINES
// ══════════════════════════════════════════════════════════
function renderTodayRoutines() {
  const container = document.getElementById('today-routines-list'); if (!container) return;
  const dayIdx = selectedDay.getDay(), key = dateKey(selectedDay);
  const all = getUserRoutines();
  const todayR = all.filter(r => r.days.split(',').map(Number).includes(dayIdx));
  if (!todayR.length) {
    container.innerHTML = `<div class="empty-state"><div class="empty-icon">🌴</div><p>No routines for ${DAYS_SHORT[dayIdx]}.<br>Enjoy your free day!</p></div>`;
    updateProgressRing(0, 0); return;
  }
  const completedIds = dbQuery('SELECT routine_id FROM completions WHERE user_id = ? AND date = ?', [currentUid, key]).map(r => r.routine_id);
  todayR.sort((a, b) => {
    const ad = completedIds.includes(a.id) ? 1 : 0, bd = completedIds.includes(b.id) ? 1 : 0;
    if (ad !== bd) return ad - bd;
    return (a.time||'').localeCompare(b.time||'');
  });
  container.innerHTML = '';
  todayR.forEach(r => {
    const done = completedIds.includes(r.id);
    const card = document.createElement('div');
    card.className = 'routine-card' + (done ? ' done' : '');
    card.style.setProperty('--card-color', r.color || 'var(--accent)');
    card.innerHTML = `
      <div class="routine-icon-wrap">${r.icon||'⭐'}</div>
      <div class="routine-info">
        <div class="routine-name">${r.name}</div>
        <div class="routine-time">${r.time ? formatTime(r.time) : 'Anytime'}</div>
      </div>
      <button class="routine-check ${done?'checked':''}" onclick="toggleRoutine(${r.id})">${done?'✓':''}</button>
    `;
    container.appendChild(card);
  });
  const doneCount = completedIds.filter(id => todayR.find(r => r.id === id)).length;
  updateProgressRing(doneCount, todayR.length);
  if (doneCount === todayR.length && todayR.length > 0)
    showNotifPopup('🎉', 'All done!', `All ${doneCount} routines completed! Great job, ${firstName()}!`);
}

window.toggleRoutine = function(routineId) {
  const key = dateKey(selectedDay);
  const exists = dbGet('SELECT id FROM completions WHERE user_id=? AND routine_id=? AND date=?', [currentUid, routineId, key]);
  if (exists) {
    dbRun('DELETE FROM completions WHERE user_id=? AND routine_id=? AND date=?', [currentUid, routineId, key]);
  } else {
    dbRun('INSERT OR IGNORE INTO completions (user_id, routine_id, date) VALUES (?,?,?)', [currentUid, routineId, key]);
    const r = dbGet('SELECT name FROM routines WHERE id=?', [routineId]);
    if (r) showToast(`✅ ${r.name} done!`);
  }
  renderTodayRoutines(); renderWeekStrip(); computeStreak();
};

function updateProgressRing(done, total) {
  const circle = document.getElementById('progress-ring-circle');
  const pctEl  = document.getElementById('progress-pct');
  if (!circle || !pctEl) return;
  const pct = total === 0 ? 0 : Math.round((done/total)*100);
  circle.style.strokeDashoffset = 150.8 - (pct/100)*150.8;
  pctEl.textContent = pct + '%';
}
function formatTime(t) {
  const [h, m] = t.split(':').map(Number);
  return `${h%12||12}:${String(m).padStart(2,'0')} ${h>=12?'PM':'AM'}`;
}

// ══════════════════════════════════════════════════════════
//  ROUTINES
// ══════════════════════════════════════════════════════════
function getUserRoutines() {
  return dbQuery('SELECT * FROM routines WHERE user_id = ? ORDER BY created_at ASC', [currentUid]);
}

function renderRoutineList() {
  const container = document.getElementById('routine-list'); if (!container) return;
  const routines = getUserRoutines();
  if (!routines.length) {
    container.innerHTML = `<div class="empty-state"><div class="empty-icon">✨</div><p>No routines yet.<br>Tap <strong>+ Add New</strong> to get started!</p></div>`;
    return;
  }
  container.innerHTML = '';
  routines.forEach(r => {
    const days = r.days.split(',').map(Number);
    const daysLabel = days.length === 7 ? 'Every day' : days.map(d => DAYS_SHORT[d]).join(', ');
    const card = document.createElement('div');
    card.className = 'routine-card';
    card.style.setProperty('--card-color', r.color || 'var(--accent)');
    card.innerHTML = `
      <div class="routine-icon-wrap">${r.icon||'⭐'}</div>
      <div class="routine-info">
        <div class="routine-name">${r.name}</div>
        <div class="routine-time">${r.time ? formatTime(r.time) : 'Anytime'}</div>
        <div class="routine-days">${daysLabel} ${r.notify?'🔔':''}</div>
      </div>
      <button class="routine-delete" onclick="promptDelete(${r.id},'${r.name.replace(/'/g,"\\'")}')">🗑</button>
    `;
    container.appendChild(card);
  });
}

window.openAddRoutine = function() {
  document.getElementById('routine-name-input').value = '';
  document.getElementById('routine-time-input').value = '';
  selectedIcon = '🌅'; selectedColor = '#7c5cfc'; selectedDays = [0,1,2,3,4,5,6];
  buildIconGrid(); buildColorGrid(); buildDaysPicker();
  const nt = document.getElementById('routine-notif-toggle'); if (nt) nt.checked = true;
  openModal('modal-add-routine');
};

window.saveRoutine = function() {
  const name = document.getElementById('routine-name-input').value.trim();
  if (!name) { showToast('⚠️ Enter a routine name'); return; }
  const time = document.getElementById('routine-time-input').value;
  const nt = document.getElementById('routine-notif-toggle');
  const notify = nt && nt.checked ? 1 : 0;
  const btn = document.getElementById('save-routine-btn'); if (btn) btn.disabled = true;
  try {
    dbRun('INSERT INTO routines (user_id,name,icon,color,time,days,notify) VALUES (?,?,?,?,?,?,?)',
      [currentUid, name, selectedIcon, selectedColor, time, selectedDays.join(','), notify]);
    closeModal('modal-add-routine');
    renderRoutineList(); renderTodayRoutines(); renderWeekStrip();
    updateUserUI(); renderProgressCharts();
    showToast('🎉 Routine saved!');
    showNotifPopup('📌', 'Routine Added', `"${name}" saved to SQLite.`);
    if (notify) scheduleNotifications();
  } catch (e) { showToast('❌ Save failed'); }
  finally { if (btn) btn.disabled = false; }
};

window.promptDelete = function(id, name) {
  pendingDeleteId = id;
  const nm = document.getElementById('delete-routine-name'); if (nm) nm.textContent = `"${name}"`;
  openModal('modal-delete');
};
window.confirmDelete = function() {
  if (!pendingDeleteId) return;
  dbRun('DELETE FROM routines     WHERE id=? AND user_id=?', [pendingDeleteId, currentUid]);
  dbRun('DELETE FROM completions  WHERE routine_id=? AND user_id=?', [pendingDeleteId, currentUid]);
  pendingDeleteId = null;
  closeModal('modal-delete');
  renderRoutineList(); renderTodayRoutines(); renderWeekStrip(); renderProgressCharts(); updateUserUI();
  showToast('🗑 Routine deleted');
};

// ══════════════════════════════════════════════════════════
//  PROGRESS
// ══════════════════════════════════════════════════════════
window.changeWeek = function(dir) { currentWeekOffset += dir; renderProgressCharts(); };

function renderProgressCharts() {
  const container = document.getElementById('progress-charts'); if (!container) return;
  const routines = getUserRoutines();
  if (!routines.length) {
    container.innerHTML = `<div class="empty-state"><div class="empty-icon">📊</div><p>Add routines to see your progress charts!</p></div>`;
    return;
  }
  const today = new Date(), dow = today.getDay();
  const mon = new Date(today); mon.setDate(today.getDate() - ((dow+6)%7) + currentWeekOffset*7);
  const end = new Date(mon); end.setDate(mon.getDate() + 6);
  const fmt = { month:'short', day:'numeric' };
  const wl = document.getElementById('week-label');
  if (wl) wl.textContent = mon.toLocaleDateString('en-IN', fmt) + ' – ' + end.toLocaleDateString('en-IN', fmt);

  const dateRange = Array.from({length:7}, (_,i) => { const d=new Date(mon); d.setDate(mon.getDate()+i); return dateKey(d); });
  container.innerHTML = '';

  routines.forEach(r => {
    const days = r.days.split(',').map(Number);
    const ph = dateRange.map(()=>'?').join(',');
    const doneRows = dbQuery(`SELECT date FROM completions WHERE user_id=? AND routine_id=? AND date IN (${ph})`, [currentUid, r.id, ...dateRange]);
    const doneDates = new Set(doneRows.map(x=>x.date));
    const barDays = dateRange.map((key,i) => {
      const d = new Date(mon); d.setDate(mon.getDate()+i);
      const sched = days.includes(d.getDay());
      return { label: DAYS_SHORT[d.getDay()], sched, done: sched && doneDates.has(key) };
    });
    const sched = barDays.filter(d=>d.sched).length;
    const done  = barDays.filter(d=>d.done).length;
    const pct   = sched===0 ? 0 : Math.round((done/sched)*100);
    const card  = document.createElement('div');
    card.className = 'chart-card';
    card.innerHTML = `
      <div class="chart-title">
        <span class="ct-icon">${r.icon}</span>
        <span class="ct-name">${r.name}</span>
        <span class="ct-pct">${pct}%</span>
      </div>
      <div class="bar-chart">
        ${barDays.map(day=>`
          <div class="bar-col">
            <div class="bar-wrap">
              <div class="bar ${day.done?'filled':'empty'}"
                style="height:${day.done?'100':day.sched?'28':'8'}%;
                       --bar-color:${r.color||'var(--accent)'};
                       opacity:${day.sched?1:.25}">
              </div>
            </div>
            <div class="bar-label">${day.label[0]}</div>
          </div>
        `).join('')}
      </div>
    `;
    container.appendChild(card);
  });
}

// ══════════════════════════════════════════════════════════
//  STREAK
// ══════════════════════════════════════════════════════════
function computeStreak() {
  const routines = getUserRoutines();
  if (!routines.length) { updateStreakBadge(0); return 0; }
  let streak = 0; const d = new Date();
  for (let i = 0; i < 365; i++) {
    const check = new Date(d); check.setDate(d.getDate()-i);
    const key = dateKey(check), idx = check.getDay();
    const dayR = routines.filter(r => r.days.split(',').map(Number).includes(idx));
    if (!dayR.length) continue;
    const ph = dayR.map(()=>'?').join(',');
    const row = dbGet(`SELECT COUNT(*) AS c FROM completions WHERE user_id=? AND date=? AND routine_id IN (${ph})`, [currentUid, key, ...dayR.map(r=>r.id)]);
    if (row && row.c === dayR.length) streak++;
    else { if (i===0) continue; break; }
  }
  updateStreakBadge(streak); return streak;
}
function updateStreakBadge(n) {
  const el = document.getElementById('streak-count'); if (el) el.textContent = n;
  const ss = document.getElementById('stat-streak');  if (ss) ss.textContent = n;
}

// ══════════════════════════════════════════════════════════
//  INSTALL BANNER
// ══════════════════════════════════════════════════════════
function showInstallBanner() {
  if (localStorage.getItem('ak_install_dismissed')) return;
  const b = document.getElementById('install-banner'); if (b) b.classList.remove('hidden');
}
window.dismissInstall = function() {
  const b = document.getElementById('install-banner'); if (b) b.classList.add('hidden');
  localStorage.setItem('ak_install_dismissed', '1');
};
window.installApp = function() {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    deferredInstallPrompt.userChoice.then(()=>{ deferredInstallPrompt=null; });
  } else { showNotifPopup('📲', 'Install', 'Tap browser menu ⋮ → "Add to Home Screen"'); }
  dismissInstall();
};

// ══════════════════════════════════════════════════════════
//  IN-APP NOTIFICATION
// ══════════════════════════════════════════════════════════
let notifTimer;
function showNotifPopup(icon, title, msg, ms = 4000) {
  let p = document.getElementById('notif-popup');
  if (!p) { p = document.createElement('div'); p.id = 'notif-popup'; p.className = 'notif-popup'; document.body.appendChild(p); }
  p.innerHTML = `<div class="notif-popup-icon">${icon}</div><div class="notif-popup-body"><div class="notif-popup-title">${title}</div><div class="notif-popup-msg">${msg}</div></div><button class="notif-popup-close" onclick="closeNotifPopup()">✕</button>`;
  p.classList.remove('hide');
  clearTimeout(notifTimer);
  if (ms > 0) notifTimer = setTimeout(closeNotifPopup, ms);
}
window.closeNotifPopup = function() {
  const p = document.getElementById('notif-popup'); if (p) { p.classList.add('hide'); setTimeout(()=>p.remove(), 350); }
};

// ══════════════════════════════════════════════════════════
//  UI BUILDERS
// ══════════════════════════════════════════════════════════
function buildIconGrid() {
  const g = document.getElementById('icon-grid'); if (!g) return; g.innerHTML = '';
  ICONS.forEach(icon => {
    const el = document.createElement('div');
    el.className = 'icon-option' + (icon===selectedIcon?' selected':'');
    el.textContent = icon;
    el.onclick = () => { selectedIcon=icon; g.querySelectorAll('.icon-option').forEach(e=>e.classList.remove('selected')); el.classList.add('selected'); };
    g.appendChild(el);
  });
}
function buildColorGrid() {
  const g = document.getElementById('color-grid'); if (!g) return; g.innerHTML = '';
  COLORS.forEach(color => {
    const el = document.createElement('div');
    el.className = 'color-option' + (color===selectedColor?' selected':'');
    el.style.background = color;
    el.onclick = () => { selectedColor=color; g.querySelectorAll('.color-option').forEach(e=>e.classList.remove('selected')); el.classList.add('selected'); };
    g.appendChild(el);
  });
}
function buildDaysPicker() {
  const p = document.getElementById('days-picker'); if (!p) return; p.innerHTML = '';
  DAYS_SHORT.forEach((name,i) => {
    const btn = document.createElement('button');
    btn.className = 'day-btn' + (selectedDays.includes(i)?' selected':'');
    btn.textContent = name[0];
    btn.onclick = () => {
      if (selectedDays.includes(i)) { if (selectedDays.length>1) selectedDays=selectedDays.filter(d=>d!==i); }
      else selectedDays.push(i);
      btn.classList.toggle('selected', selectedDays.includes(i));
    };
    p.appendChild(btn);
  });
}
window.buildAvatarGrid = function() {
  const g = document.getElementById('avatar-grid'); if (!g) return; g.innerHTML = '';
  const u = getUser();
  AVATARS.forEach(av => {
    const el = document.createElement('div');
    el.className = 'avatar-option' + (av===(u?.avatar||'😊')?' selected':'');
    el.textContent = av;
    el.onclick = () => { g.querySelectorAll('.avatar-option').forEach(e=>e.classList.remove('selected')); el.classList.add('selected'); applyAvatar(av); };
    g.appendChild(el);
  });
};

// ══════════════════════════════════════════════════════════
//  MODALS / TABS / TOAST / UTILS
// ══════════════════════════════════════════════════════════
window.openModal  = id => { const el=document.getElementById(id); if(el) el.classList.add('open'); };
window.closeModal = id => { const el=document.getElementById(id); if(el) el.classList.remove('open'); };
window.closeModalOutside = (e,id) => { if(e.target.id===id) closeModal(id); };
window.openProfile = () => { updateUserUI(); buildAvatarGrid(); openModal('modal-profile'); };
window.openAvatarPicker = () => { buildAvatarGrid(); openModal('modal-avatar'); };

window.switchTab = tab => {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab===tab));
  document.querySelectorAll('.tab-content').forEach(c => c.classList.toggle('active', c.id==='tab-'+tab));
  if (tab==='progress') renderProgressCharts();
  if (tab==='today')    { renderTodayRoutines(); renderWeekStrip(); }
  if (tab==='routine')  renderRoutineList();
};

let toastT;
function showToast(msg) {
  let t = document.querySelector('.toast');
  if (!t) { t=document.createElement('div'); t.className='toast'; document.body.appendChild(t); }
  t.textContent=msg; t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(()=>t.classList.remove('show'), 2500);
}

function dateKey(d) { return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function isToday(d) { const t=new Date(); return d.getFullYear()===t.getFullYear()&&d.getMonth()===t.getMonth()&&d.getDate()===t.getDate(); }

// ══════════════════════════════════════════════════════════
//  SERVICE WORKER REGISTRATION
// ══════════════════════════════════════════════════════════
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then(reg => {
      console.log('SW registered:', reg.scope);
    }).catch(err => {
      console.log('SW registration failed:', err);
    });
  });
}

// Show/hide install button in profile based on whether app is already installed
window.addEventListener('appinstalled', () => {
  const btn = document.getElementById('install-profile-btn');
  if (btn) { btn.textContent = '✅ App Installed!'; btn.disabled = true; btn.style.opacity = '.6'; }
  deferredInstallPrompt = null;
});

// triggerInstall — called from profile modal install button
window.triggerInstall = function() {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    deferredInstallPrompt.userChoice.then(choice => {
      if (choice.outcome === 'accepted') {
        showToast('🎉 Installing AK Routine Follower!');
      }
      deferredInstallPrompt = null;
    });
  } else if (window.matchMedia('(display-mode: standalone)').matches) {
    showToast('✅ App already installed!');
  } else {
    // Show manual instructions modal-style
    showNotifPopup('📲', 'How to Install',
      'Android Chrome: tap ⋮ menu → "Add to Home Screen"\niOS Safari: tap Share → "Add to Home Screen"',
      8000
    );
  }
};
