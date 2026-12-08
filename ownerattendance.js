/* GTG Fitness - Owner/Admin Attendance (Supabase)
 * Load AFTER supabase-client.js and attendance-channel.js.
 * Reads employee and member attendance from their existing Supabase tables,
 * then supplies the combined records to the existing attendance widget.
 * This file does not write attendance records; scanner write integration is separate.
 */
(function () {
  'use strict';
  var STORAGE_KEY = 'gtg_attendance_channel_v1';
  var REFRESH_MS = 30000;
  var refreshTimer = null;
  var isRefreshing = false;
  window.GTG_ATTENDANCE_SCAN = async function (code) {
    var client = await window.GTG_SUPABASE_READY;
    var result = await client.rpc('redeem_attendance_code', { p_code: String(code || '').trim().toUpperCase() });
    if (result.error) throw result.error;
    await refresh();
    return result.data;
  };

  function pad(value) {
    return value < 10 ? '0' + value : String(value);
  }

  function dateFromTimestamp(value) {
    var date = new Date(value);
    if (isNaN(date.getTime())) return '';

    var parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(date);

    var values = {};
    parts.forEach(function (part) {
      values[part.type] = part.value;
    });

    return values.year + '-' + values.month + '-' + values.day;
  }

  // Get the time in Philippine time.
  function timeFromTimestamp(value) {
    if (!value) return null;

    var date = new Date(value);
    if (isNaN(date.getTime())) return null;

    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Manila',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).format(date);
  }

  function timeFromSqlTime(value) {
    if (!value) return null;
    return String(value).slice(0, 5);
  }

  function safeName(first, last) {
    return [first || '', last || '']
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function writeToAttendanceChannel(rows) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
    } catch (error) {
      throw new Error('Could not update the attendance display in this browser.');
    }

    // Notify the existing attendance widget that its records have changed.
    try {
      if ('BroadcastChannel' in window) {
        var channel = new BroadcastChannel('gtg-attendance-channel');
        channel.postMessage('changed');
        channel.close();
      }
    } catch (error) {
      // The widget will still pick up the records on its next refresh.
    }
  }

  function showError(message) {
    console.error('Staff attendance:', message);
    var host = document.querySelector('[data-attendance-channel]');
    if (!host) return;
    var notice = host.querySelector('[data-owner-attendance-error]');
    if (!notice) {
      notice = document.createElement('p');
      notice.setAttribute('data-owner-attendance-error', '');
      notice.style.cssText =
        'margin:10px 0;padding:10px 12px;border-radius:8px;' +
        'background:#fde7e5;color:#b3261e;font-size:14px;';
      host.insertBefore(notice, host.firstChild);
    }
    notice.textContent = message;
  }

  function clearError() {
    var notice = document.querySelector('[data-owner-attendance-error]');
    if (notice) notice.remove();
  }

  function fetchRows(client, table, columns, orderColumn) {
    var query = client.from(table).select(columns);

    if (orderColumn) {
      query = query.order(orderColumn, {
        ascending: false
      });
    }

    return query.then(function (result) {
      if (result.error) throw result.error;
      return result.data || [];
    });
  }

  function refresh() {
    if (isRefreshing) return Promise.resolve();
    isRefreshing = true;
    return window.GTG_SUPABASE_READY.then(function (client) {
      // Retrieve attendance and the related employee/member information.
      return Promise.all([
        fetchRows(
          client,
          'tbl_employeeattendance',
          '*',
          'attendancedate'
        ),
        fetchRows(
          client,
          'tbl_memberattendance',
          '*',
          'timein'
        ),
        fetchRows(
          client,
          'tbl_employee',
          'employeeid,userid,firstname,lastname'
        ),
        fetchRows(
          client,
          'tbl_member',
          'memberid,userid,firstname,lastname'
        ),
        fetchRows(
          client,
          'tbl_user',
          'userid,usertypeid'
        ),
        fetchRows(
          client,
          'tbl_usertype',
          'usertypeid,typename'
        )
      ]).then(function (results) {
        var employeeAttendance = results[0];
        var memberAttendance = results[1];
        var employees = results[2];
        var members = results[3];
        var users = results[4];
        var userTypes = results[5];
        var employeeById = {};
        var memberById = {};
        var userById = {};
        var typeById = {};
        // Create lookup objects for faster matching.
        employees.forEach(function (employee) {
          employeeById[String(employee.employeeid)] = employee;
        });
        members.forEach(function (member) {
          memberById[String(member.memberid)] = member;
        });
        users.forEach(function (user) {
          userById[String(user.userid)] = user;
        });
        userTypes.forEach(function (type) {
          typeById[String(type.usertypeid)] =
            String(type.typename || '').toLowerCase();
        });
        var combined = [];

        // OWNER, ADMIN, AND TRAINER ATTENDANCE
        employeeAttendance.forEach(function (record) {
          var employee = employeeById[String(record.employeeid)];
          if (!employee) return;
          var user = userById[String(employee.userid)];
          var role = user && typeById[String(user.usertypeid)];
          // Only include Owner, Admin, and Trainer.
          if (
            role !== 'owner' &&
            role !== 'admin' &&
            role !== 'trainer'
          ) {
            return;
          }
          var first = employee.firstname || '';
          var last = employee.lastname || '';
          var name = safeName(first, last);

          var date = record.attendancedate
            ? String(record.attendancedate).slice(0, 10)
            : '';
          combined.push({
            id: 'employee-' + record.employeeattendanceid,
            actor: role,
            userId: String(employee.userid),
            first: first,
            last: last,
            name: name,
            cls: 'Gym use',
            date: date,
            timeIn: timeFromSqlTime(record.timein),
            timeOut: timeFromSqlTime(record.timeout),
            status: record.status || ''
          });
        });

        // MEMBER ATTENDANCE
        memberAttendance.forEach(function (record) {

          var member = memberById[String(record.memberid)];
          if (!member) return;

          var first = member.firstname || '';
          var last = member.lastname || '';
          var name = safeName(first, last);

          combined.push({
            id: 'member-' + record.memberattendanceid,
            actor: 'member',

            // The member QR payload contains tbl_User.UserID.
            userId: String(member.userid),

            first: first,
            last: last,
            name: name,
            cls: 'Gym use',

            // Member attendance uses TIMESTAMPTZ.
            date: dateFromTimestamp(record.timein),
            timeIn: timeFromTimestamp(record.timein),
            timeOut: timeFromTimestamp(record.timeout),

            status: record.status || ''
          });
        });

        // Sort newest attendance records first.
        combined.sort(function (a, b) {
          return (b.date + (b.timeIn || '')).localeCompare(
            a.date + (a.timeIn || '')
          );
        });

        // Send the combined records to the existing attendance widget.
        writeToAttendanceChannel(combined);

        clearError();
      });

    }).catch(function (error) {

      var message = error && error.message
        ? error.message
        : 'Could not load attendance from Supabase.';

      showError(message);

    }).then(function () {
      isRefreshing = false;
    }, function (error) {
      isRefreshing = false;
      throw error;
    });
  }

  function init() {
    var host = document.querySelector(
      '[data-attendance-channel][data-actor="owner"], [data-attendance-channel][data-actor="admin"]'
    );
    if (!host) return;
    var form = document.createElement('form');
    form.style.cssText = 'display:flex;gap:8px;align-items:center;margin:12px 0;flex-wrap:wrap';
    var input = document.createElement('input');
    input.placeholder = 'Enter attendance code';
    input.setAttribute('aria-label', 'Attendance code');
    input.required = true;
    input.className = 'ac-input';
    var button = document.createElement('button');
    button.type = 'submit'; button.className = 'btn btn-navy'; button.textContent = 'Enter code';
    var message = document.createElement('span'); message.setAttribute('role', 'status');
    form.appendChild(input); form.appendChild(button); form.appendChild(message);
    host.insertBefore(form, host.firstChild);
    form.addEventListener('submit', async function (event) {
      event.preventDefault(); button.disabled = true; message.textContent = 'Saving…';
      try {
        var result = await window.GTG_ATTENDANCE_SCAN(input.value);
        message.textContent = result.name + ' checked ' + (result.action === 'out' ? 'out' : 'in');
        input.value = '';
      } catch (error) { message.textContent = error.message || 'Could not save attendance.'; }
      button.disabled = false;
    });
    if (!window.GTG_SUPABASE_READY) {
      showError(
        'Supabase client is not loaded. Check the script order in ownerattendance.html.'
      );
      return;
    }
    // Load attendance when the page opens.
    refresh();
    // Refresh every 30 seconds.
    refreshTimer = window.setInterval(refresh, REFRESH_MS);
    // Refresh when staff return to this browser tab.
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        refresh();
      }
    });
    window.addEventListener('beforeunload', function () {
      if (refreshTimer) {
        window.clearInterval(refreshTimer);
      }
    });
  }
  
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
