/**
 * Life's Epicenter <-> Google Calendar sync.
 * Lives in your own Google account (script.google.com) and runs every 10 minutes.
 *
 * Setup: paste this whole file into a new Apps Script project, put your calendar key
 * on the KEY line, pick "setup" in the toolbar, press Run and click Allow. That's it.
 *
 *  - Events on the calendars listed in CALENDARS show up in the app's Calendar page.
 *    Edits or deletes made to them in the app go back to Google (except repeating events).
 *  - App events and open to-dos with a due date show up in Google on a calendar
 *    called "Life's Epicenter". Move or rename one there and the app follows.
 *    To-dos start with "☐". Finish a to-do in the app and it disappears from Google.
 */

var KEY = 'PASTE-YOUR-CALENDAR-KEY-HERE';
var CALENDARS = ['yaruvideo@gmail.com', 'alkgamedev@gmail.com'];
var APP_CALENDAR = "Life's Epicenter";
var DAYS_BACK = 14;
var DAYS_AHEAD = 90;

var SUPABASE_URL = 'https://xlxhmgqfwuzhjfgkxuob.supabase.co';
var ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhseGhtZ3Fmd3V6aGpmZ2t4dW9iIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI3ODE0NjYsImV4cCI6MjEwODM1NzQ2Nn0.7kr-HBuH1EbZtsKKNvOE0z7UD2_mm332T_e0Ip_tlAk';
var TASK_MARK = '☐ ';
var COLORS = { yaru: CalendarApp.EventColor.MAUVE, hannah: CalendarApp.EventColor.PALE_RED, both: CalendarApp.EventColor.PALE_GREEN };

/** Run this once. It makes the "Life's Epicenter" calendar, does a first sync and turns on the 10-minute timer. */
function setup() {
  appCalendar_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sync') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sync').timeBased().everyMinutes(10).create();
  sync();
  Logger.log('All set. Calendar sync now runs every 10 minutes.');
}

/** Turns the timer off. Your calendars and the app keep what they have. */
function stop() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sync') ScriptApp.deleteTrigger(t);
  });
}

function sync() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    var items = rpc_('gcal_out', { token: KEY });
    var changes = [];
    pushGoogleEdits_(items, changes);
    var appCal = appCalendar_();
    var mirror = mirrorAppItems_(appCal, items, changes);
    if (changes.length) {
      var stamps = rpc_('gcal_back', { token: KEY, changes: changes }) || {};
      // Remember the app's new edit time so its own change isn't sent back to Google as "new".
      Object.keys(stamps).forEach(function (id) { if (mirror.state[id]) mirror.state[id].app = stamps[id]; });
    }
    mirror.save();
    pullGoogle_();
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Google -> app ---------- */

function pullGoogle_() {
  var tz = tz_();
  var start = new Date(); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - DAYS_BACK);
  var end = new Date(start); end.setDate(end.getDate() + DAYS_BACK + DAYS_AHEAD);
  var events = [];
  CALENDARS.forEach(function (id) {
    var cal = CalendarApp.getCalendarById(id);
    if (!cal) return;
    cal.getEvents(start, end).forEach(function (e) {
      var allDay = e.isAllDayEvent();
      events.push({
        gid: gid_(e),
        title: e.getTitle(),
        date: Utilities.formatDate(e.getStartTime(), tz, 'yyyy-MM-dd'),
        time: allDay ? '' : Utilities.formatDate(e.getStartTime(), tz, 'HH:mm'),
        end: allDay ? '' : Utilities.formatDate(e.getEndTime(), tz, 'HH:mm'),
        notes: e.getDescription() || '',
        calendar: cal.getName(),
        who: 'yaru',
        repeats: e.isRecurringEvent()
      });
    });
  });
  rpc_('gcal_in', {
    token: KEY,
    range_start: Utilities.formatDate(start, tz, 'yyyy-MM-dd'),
    range_end: Utilities.formatDate(end, tz, 'yyyy-MM-dd'),
    events: events
  });
}

// Same id format the Google Calendar API uses, so nothing gets copied in twice.
function gid_(e) {
  var base = e.getId().replace(/@google\.com$/, '');
  if (!e.isRecurringEvent()) return base;
  var s = e.getStartTime();
  return base + '_' + (e.isAllDayEvent()
    ? Utilities.formatDate(s, tz_(), 'yyyyMMdd')
    : Utilities.formatDate(s, 'UTC', "yyyyMMdd'T'HHmmss'Z'"));
}

/* ---------- Google events edited or deleted in the app ---------- */

function pushGoogleEdits_(items, changes) {
  items.forEach(function (it) {
    if (it.kind !== 'event' || it.source !== 'google' || !it.googleEdit) return;
    var ev = findGoogleEvent_(it);
    if (ev) {
      if (it.googleEdit === 'delete') ev.deleteEvent();
      else applyToEvent_(ev, it, it.title);
    }
    if (it.googleEdit === 'delete') changes.push({ id: it.id, op: 'delete' });
    changes.push({ id: it.id, op: 'clear' });
  });
}

function findGoogleEvent_(it) {
  var gid = it.id.replace(/^gcal-/, '');
  for (var i = 0; i < CALENDARS.length; i++) {
    var cal = CalendarApp.getCalendarById(CALENDARS[i]);
    if (!cal || cal.getName() !== it.calendar) continue;
    var ev = cal.getEventById(gid.split('_')[0] + '@google.com');
    if (ev && !ev.isRecurringEvent()) return ev;
    return null; // repeating events are changed in Google only
  }
  return null;
}

/* ---------- app -> Google ("Life's Epicenter" calendar) ---------- */

function mirrorAppItems_(cal, items, changes) {
  var props = PropertiesService.getScriptProperties();
  var state = JSON.parse(props.getProperty('mirror') || '{}');
  var seen = {};
  items.forEach(function (it) {
    if (it.source === 'google') return;
    var date = it.kind === 'task' ? it.due : it.date;
    if (!date) return;
    seen[it.id] = true;
    var s = state[it.id];
    var ev = s ? safeGet_(cal, s.gid) : null;
    if (s && !ev && it.kind === 'event') {
      // Deleted in Google: delete it in the app too.
      changes.push({ id: it.id, op: 'delete' });
      delete state[it.id];
      return;
    }
    var title = it.kind === 'task' ? TASK_MARK + it.title : it.title;
    if (!ev) {
      ev = applyToEvent_(null, it, title, cal);
      state[it.id] = { gid: ev.getId(), app: it.updated_at, g: ev.getLastUpdated().getTime() };
      return;
    }
    var appChanged = it.updated_at > s.app;
    var googleChanged = ev.getLastUpdated().getTime() > s.g;
    if (googleChanged && !appChanged) {
      var set = readEvent_(ev, it.kind);
      changes.push({ id: it.id, op: 'set', set: set });
      state[it.id] = { gid: s.gid, app: it.updated_at, g: ev.getLastUpdated().getTime() };
    } else if (appChanged) {
      applyToEvent_(ev, it, title);
      state[it.id] = { gid: s.gid, app: it.updated_at, g: ev.getLastUpdated().getTime() };
    }
  });
  // Finished, deleted or undated items leave Google.
  Object.keys(state).forEach(function (id) {
    if (seen[id]) return;
    var ev = safeGet_(cal, state[id].gid);
    if (ev) ev.deleteEvent();
    delete state[id];
  });
  return { state: state, save: function () { props.setProperty('mirror', JSON.stringify(state)); } };
}

function applyToEvent_(ev, it, title, cal) {
  var date = it.kind === 'task' ? it.due : it.date;
  var day = parseDay_(date);
  var timed = it.kind === 'event' && it.time;
  var start = timed ? at_(day, it.time) : day;
  var end;
  if (timed) {
    end = it.endTime ? at_(day, it.endTime) : new Date(start.getTime() + 3600000);
    if (end <= start) end = new Date(start.getTime() + 3600000);
  }
  if (!ev) {
    ev = timed ? cal.createEvent(title, start, end) : cal.createAllDayEvent(title, day);
  } else {
    if (ev.getTitle() !== title) ev.setTitle(title);
    if (timed) ev.setTime(start, end); else ev.setAllDayDate(day);
  }
  var notes = it.notes || '';
  if ((ev.getDescription() || '') !== notes) ev.setDescription(notes);
  if (it.source !== 'google' && COLORS[it.who || it.owner]) ev.setColor(COLORS[it.who || it.owner]);
  return ev;
}

function readEvent_(ev, kind) {
  var tz = tz_();
  var date = Utilities.formatDate(ev.getStartTime(), tz, 'yyyy-MM-dd');
  var title = ev.getTitle();
  if (kind === 'task') {
    if (title.indexOf(TASK_MARK) === 0) title = title.slice(TASK_MARK.length);
    return { title: title, due: date, notes: ev.getDescription() || '' };
  }
  var allDay = ev.isAllDayEvent();
  return {
    title: title,
    date: date,
    time: allDay ? '' : Utilities.formatDate(ev.getStartTime(), tz, 'HH:mm'),
    endTime: allDay ? '' : Utilities.formatDate(ev.getEndTime(), tz, 'HH:mm'),
    notes: ev.getDescription() || ''
  };
}

/* ---------- helpers ---------- */

function appCalendar_() {
  var found = CalendarApp.getCalendarsByName(APP_CALENDAR);
  if (found.length) return found[0];
  return CalendarApp.createCalendar(APP_CALENDAR, { color: CalendarApp.Color.PURPLE, timeZone: tz_() });
}

function safeGet_(cal, id) {
  try { return cal.getEventById(id); } catch (e) { return null; }
}

function tz_() { return CalendarApp.getDefaultCalendar().getTimeZone(); }

function parseDay_(s) {
  var p = s.split('-');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
}

function at_(day, hhmm) {
  var p = hhmm.split(':');
  var d = new Date(day);
  d.setHours(Number(p[0]), Number(p[1]), 0, 0);
  return d;
}

function rpc_(fn, body) {
  var res = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/' + fn, {
    method: 'post',
    contentType: 'application/json',
    headers: { apikey: ANON_KEY, Authorization: 'Bearer ' + ANON_KEY },
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  });
  if (res.getResponseCode() >= 300) throw new Error(fn + ' failed: ' + res.getContentText());
  return JSON.parse(res.getContentText() || 'null');
}
