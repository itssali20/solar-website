(function () {
  'use strict';

  /* ---------------- helpers ---------------- */

  var $ = function (id) { return document.getElementById(id); };

  function api(path, options) {
    options = options || {};
    var opts = {
      method: options.method || 'GET',
      credentials: 'same-origin',
      headers: {}
    };
    if (options.body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(options.body);
    }
    if (options.raw) {
      delete opts.headers['Content-Type'];
      opts.body = options.raw;
    }

    return fetch('/api/admin' + path, opts).then(function (r) {
      return r.json().then(function (body) {
        if (r.status === 401) showLogin();
        return { status: r.status, body: body };
      });
    });
  }

  function show(el, message, kind) {
    el.textContent = message;
    el.className = 'alert alert--' + (kind || 'error');
    el.hidden = false;
  }

  function hide(el) { el.hidden = true; }

  function flash(el, message) {
    show(el, message, 'ok');
    setTimeout(function () { hide(el); }, 4000);
  }

  /** Safe text-only cell. */
  function cell(text, className) {
    var td = document.createElement('td');
    td.textContent = text === null || text === undefined ? '' : String(text);
    if (className) td.className = className;
    return td;
  }

  function subtractMonths(date, months) {
    var target = new Date(date.getFullYear(), date.getMonth() - months, 1);
    var lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(date.getDate(), lastDay));
    return target;
  }

  function isoDate(d) {
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  /* ---------------- auth / shell ---------------- */

  var loginScreen = $('loginScreen');
  var app = $('app');
  var settingsCache = {};

  function showLogin() {
    app.hidden = true;
    loginScreen.hidden = false;
  }

  function showApp(username) {
    loginScreen.hidden = true;
    app.hidden = false;
    $('whoami').textContent = username || '';
    loadSettings();
    switchView('dashboard');
  }

  api('/me').then(function (res) {
    if (res.body && res.body.authenticated) showApp(res.body.username);
    else showLogin();
  });

  $('loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    hide($('loginAlert'));
    $('loginBtn').disabled = true;

    api('/login', {
      method: 'POST',
      body: { username: $('username').value, password: $('password').value }
    })
      .then(function (res) {
        if (res.body && res.body.ok) {
          $('password').value = '';
          showApp(res.body.username);
        } else {
          show($('loginAlert'), (res.body && res.body.error) || 'Login failed.');
        }
      })
      .catch(function () {
        show($('loginAlert'), 'Could not reach the server.');
      })
      .finally(function () { $('loginBtn').disabled = false; });
  });

  $('logoutBtn').addEventListener('click', function () {
    api('/logout', { method: 'POST' }).then(showLogin);
  });

  /* ---------------- view switching ---------------- */

  function switchView(name) {
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('is-active', t.dataset.view === name);
    });
    document.querySelectorAll('.view').forEach(function (v) {
      v.classList.toggle('is-active', v.dataset.view === name);
    });

    if (name === 'dashboard') loadStats();
    if (name === 'modules') loadModules();
    if (name === 'settings') loadSettings(true);
    if (name === 'add') updateAddHints();
  }

  document.querySelectorAll('.tab').forEach(function (tab) {
    tab.addEventListener('click', function () { switchView(tab.dataset.view); });
  });

  /* ---------------- dashboard ---------------- */

  function loadStats() {
    api('/stats').then(function (res) {
      var s = res.body;
      if (!s || !s.ok) return;

      $('statModules').textContent = s.totalModules;
      $('statQueries').textContent = s.totalQueries;
      $('statFailed').textContent = s.failedLookups;

      var recent = $('recentBody');
      recent.innerHTML = '';
      if (!s.recent.length) {
        recent.appendChild(emptyRow(3, 'No lookups yet.'));
      } else {
        s.recent.forEach(function (r) {
          var tr = document.createElement('tr');
          tr.appendChild(cell(r.serial_number, 'mono'));

          var td = document.createElement('td');
          var pill = document.createElement('span');
          pill.className = 'pill ' + (r.found ? 'pill--ok' : 'pill--miss');
          pill.textContent = r.found ? 'Found' : 'Not found';
          td.appendChild(pill);
          tr.appendChild(td);

          tr.appendChild(cell(r.queried_at));
          recent.appendChild(tr);
        });
      }

      var top = $('topBody');
      top.innerHTML = '';
      if (!s.topQueried.length) {
        top.appendChild(emptyRow(2, 'No lookups yet.'));
      } else {
        s.topQueried.forEach(function (r) {
          var tr = document.createElement('tr');
          tr.appendChild(cell(r.serial_number, 'mono'));
          tr.appendChild(cell(r.query_times));
          top.appendChild(tr);
        });
      }
    });
  }

  function emptyRow(span, text) {
    var tr = document.createElement('tr');
    var td = cell(text, 'muted');
    td.colSpan = span;
    tr.appendChild(td);
    return tr;
  }

  /* ---------------- modules list ---------------- */

  var page = 1;
  var searchTerm = '';

  function loadModules() {
    var qs = '?page=' + page + '&limit=25&search=' + encodeURIComponent(searchTerm);

    api('/modules' + qs).then(function (res) {
      var data = res.body;
      var body = $('modulesBody');
      body.innerHTML = '';

      if (!data || !data.ok) return;

      if (!data.rows.length) {
        body.appendChild(emptyRow(9, searchTerm ? 'No matches.' : 'No serial numbers yet.'));
      } else {
        data.rows.forEach(function (r) {
          var tr = document.createElement('tr');
          tr.appendChild(cell(r.serial_number, 'mono'));
          tr.appendChild(cell(r.module_type));
          tr.appendChild(cell(r.module_grade));
          tr.appendChild(cell(r.ship_to_country));
          tr.appendChild(cell(r.importer_name));
          tr.appendChild(cell(r.date_of_production));
          tr.appendChild(cell(r.date_of_shipment));
          tr.appendChild(cell(r.query_times, 'num'));

          var actions = document.createElement('td');

          var editBtn = document.createElement('button');
          editBtn.className = 'btn--link';
          editBtn.textContent = 'Edit';
          editBtn.addEventListener('click', function () { openEdit(r); });

          var delBtn = document.createElement('button');
          delBtn.className = 'btn--link';
          delBtn.textContent = 'Delete';
          delBtn.addEventListener('click', function () { removeModule(r); });

          actions.appendChild(editBtn);
          actions.appendChild(delBtn);
          tr.appendChild(actions);

          body.appendChild(tr);
        });
      }

      $('pageInfo').textContent =
        'Page ' + data.page + ' of ' + data.pages + ' — ' + data.total + ' total';
      $('prevPage').disabled = data.page <= 1;
      $('nextPage').disabled = data.page >= data.pages;
    });
  }

  var searchTimer;
  $('searchInput').addEventListener('input', function (e) {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      searchTerm = e.target.value.trim();
      page = 1;
      loadModules();
    }, 300);
  });

  $('prevPage').addEventListener('click', function () {
    if (page > 1) { page--; loadModules(); }
  });
  $('nextPage').addEventListener('click', function () {
    page++; loadModules();
  });

  function removeModule(row) {
    if (!confirm('Delete serial number "' + row.serial_number + '"?')) return;
    api('/modules/' + row.id, { method: 'DELETE' }).then(function () { loadModules(); });
  }

  /* ---------------- edit modal ---------------- */

  var editModal = $('editModal');

  function openEdit(row) {
    hide($('editAlert'));
    $('e_id').value = row.id;
    $('e_serial').value = row.serial_number;
    $('e_type').value = row.module_type;
    $('e_grade').value = row.module_grade;
    $('e_country').value = row.ship_to_country;
    $('e_importer').value = row.importer_name;
    $('e_prod').value = row.date_of_production;
    $('e_ship').value = row.date_of_shipment;
    editModal.hidden = false;
  }

  function closeEdit() { editModal.hidden = true; }

  editModal.querySelectorAll('[data-close]').forEach(function (el) {
    el.addEventListener('click', closeEdit);
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !editModal.hidden) closeEdit();
  });

  $('editForm').addEventListener('submit', function (e) {
    e.preventDefault();
    hide($('editAlert'));

    api('/modules/' + $('e_id').value, {
      method: 'PUT',
      body: {
        serial_number: $('e_serial').value,
        module_type: $('e_type').value,
        module_grade: $('e_grade').value,
        ship_to_country: $('e_country').value,
        importer_name: $('e_importer').value,
        date_of_production: $('e_prod').value,
        date_of_shipment: $('e_ship').value
      }
    }).then(function (res) {
      if (res.body && res.body.ok) {
        closeEdit();
        loadModules();
      } else {
        show($('editAlert'), (res.body && res.body.error) || 'Could not save.');
      }
    });
  });

  /* ---------------- add single ---------------- */

  function updateAddHints() {
    var prodOff = Number(settingsCache.production_offset_months || 2);
    var shipOff = Number(settingsCache.shipment_offset_months || 1);
    var now = new Date();

    $('a_prodHint').textContent =
      'Leave blank to use ' + isoDate(subtractMonths(now, prodOff)) +
      ' (' + prodOff + ' months before today).';
    $('a_shipHint').textContent =
      'Leave blank to use ' + isoDate(subtractMonths(now, shipOff)) +
      ' (' + shipOff + ' months before today).';
  }

  $('addForm').addEventListener('submit', function (e) {
    e.preventDefault();
    hide($('addAlert'));
    hide($('addOk'));

    var payload = { serial_number: $('a_serial').value.trim() };
    if ($('a_type').value.trim())     payload.module_type = $('a_type').value.trim();
    if ($('a_grade').value.trim())    payload.module_grade = $('a_grade').value.trim();
    if ($('a_country').value.trim())  payload.ship_to_country = $('a_country').value.trim();
    if ($('a_importer').value.trim()) payload.importer_name = $('a_importer').value.trim();
    if ($('a_prod').value)            payload.date_of_production = $('a_prod').value;
    if ($('a_ship').value)            payload.date_of_shipment = $('a_ship').value;

    api('/modules', { method: 'POST', body: payload }).then(function (res) {
      if (res.body && res.body.ok) {
        flash($('addOk'), 'Added "' + res.body.row.serial_number + '".');
        $('addForm').reset();
        $('a_serial').focus();
        updateAddHints();
      } else {
        show($('addAlert'), (res.body && res.body.error) || 'Could not add.');
      }
    });
  });

  /* ---------------- bulk import ---------------- */

  var FMT_HELP = {
    list:
      'One serial number per line. Every other field uses the defaults from Settings.',
    csv:
      'First row is the header. "Serial Number" is required; any other column is ' +
      'optional and falls back to the Settings default. Dates must be YYYY-MM-DD.',
    json:
      'An array of objects, or { "modules": [ ... ] }. Only serial_number is ' +
      'required; other keys fall back to the Settings defaults.'
  };

  var FMT_SAMPLE = {
    list: 'CS6R410MS0001\nCS6R410MS0002\nCS6R410MS0003',
    csv:
      'Serial Number,Module Type,Module Grade,Ship To Country,Importer\'s Name\n' +
      'CS6R410MS0001,CS6R-410MS,A,Pakistan,Solar Import Co.\n' +
      'CS6R410MS0002,,,,',
    json:
      '[\n' +
      '  { "serial_number": "CS6R410MS0001" },\n' +
      '  { "serial_number": "CS6R410MS0002", "importer_name": "Other Importer" }\n' +
      ']'
  };

  function currentFormat() {
    return document.querySelector('input[name="fmt"]:checked').value;
  }

  function renderFmtHelp() {
    var fmt = currentFormat();
    var box = $('fmtHelp');
    box.innerHTML = '';

    var p = document.createElement('div');
    p.textContent = FMT_HELP[fmt];

    var pre = document.createElement('pre');
    pre.textContent = FMT_SAMPLE[fmt];

    box.appendChild(p);
    box.appendChild(pre);
    $('impText').placeholder = FMT_SAMPLE[fmt];
  }

  document.querySelectorAll('input[name="fmt"]').forEach(function (r) {
    r.addEventListener('change', renderFmtHelp);
  });
  renderFmtHelp();

  $('impBtn').addEventListener('click', function () {
    hide($('impAlert'));
    hide($('impOk'));
    $('impReport').hidden = true;

    var mode = document.querySelector('input[name="impMode"]:checked').value;
    var fmt = currentFormat();
    var file = $('impFile').files[0];
    var text = $('impText').value.trim();

    if (!file && !text) {
      show($('impAlert'), 'Paste some data or choose a file first.');
      return;
    }

    $('impBtn').disabled = true;

    var request;
    if (file) {
      var fd = new FormData();
      fd.append('file', file);
      fd.append('format', fmt);
      fd.append('mode', mode);
      request = api('/import', { method: 'POST', raw: fd });
    } else {
      request = api('/import', {
        method: 'POST',
        body: { text: text, format: fmt, mode: mode }
      });
    }

    request
      .then(function (res) {
        var b = res.body || {};
        if (!b.ok) {
          show($('impAlert'), b.error || 'Import failed.');
          return;
        }

        var report = $('impReport');
        report.innerHTML = '';

        var summary = document.createElement('div');
        summary.innerHTML =
          '<strong>' + b.inserted + '</strong> added · ' +
          '<strong>' + b.updated + '</strong> updated · ' +
          '<strong>' + b.skipped + '</strong> skipped · ' +
          'out of ' + b.total + ' rows';
        report.appendChild(summary);

        if (b.errors && b.errors.length) {
          var ul = document.createElement('ul');
          b.errors.slice(0, 200).forEach(function (err) {
            var li = document.createElement('li');
            li.textContent =
              'Row ' + err.line + (err.serial ? ' (' + err.serial + ')' : '') +
              ': ' + err.error;
            ul.appendChild(li);
          });
          report.appendChild(ul);

          if (b.errors.length > 200) {
            var more = document.createElement('div');
            more.className = 'muted';
            more.textContent = '…and ' + (b.errors.length - 200) + ' more.';
            report.appendChild(more);
          }
        }

        report.hidden = false;
        flash($('impOk'), 'Import finished.');
        $('impText').value = '';
        $('impFile').value = '';
      })
      .catch(function () {
        show($('impAlert'), 'Could not reach the server.');
      })
      .finally(function () { $('impBtn').disabled = false; });
  });

  /* ---------------- settings ---------------- */

  function loadSettings(fill) {
    return api('/settings').then(function (res) {
      if (!res.body || !res.body.ok) return;
      settingsCache = res.body.settings;

      if (fill) {
        $('s_type').value = settingsCache.module_type || '';
        $('s_grade').value = settingsCache.module_grade || '';
        $('s_country').value = settingsCache.ship_to_country || '';
        $('s_importer').value = settingsCache.importer_name || '';
        $('s_prodOff').value = settingsCache.production_offset_months || '2';
        $('s_shipOff').value = settingsCache.shipment_offset_months || '1';
        updateOffsetPreview();
      }
      updateAddHints();
    });
  }

  function updateOffsetPreview() {
    var now = new Date();
    var prodOff = Number($('s_prodOff').value || 0);
    var shipOff = Number($('s_shipOff').value || 0);

    $('offsetPreview').textContent =
      'A serial uploaded today (' + isoDate(now) + ') would show production ' +
      isoDate(subtractMonths(now, prodOff)) + ' and shipment ' +
      isoDate(subtractMonths(now, shipOff)) + '. These dates are then fixed forever.';
  }

  $('s_prodOff').addEventListener('input', updateOffsetPreview);
  $('s_shipOff').addEventListener('input', updateOffsetPreview);

  $('settingsForm').addEventListener('submit', function (e) {
    e.preventDefault();
    hide($('setAlert'));
    hide($('setOk'));

    api('/settings', {
      method: 'PUT',
      body: {
        module_type: $('s_type').value,
        module_grade: $('s_grade').value,
        ship_to_country: $('s_country').value,
        importer_name: $('s_importer').value,
        production_offset_months: $('s_prodOff').value,
        shipment_offset_months: $('s_shipOff').value
      }
    }).then(function (res) {
      if (res.body && res.body.ok) {
        settingsCache = res.body.settings;
        updateAddHints();
        flash($('setOk'), 'Settings saved.');
      } else {
        show($('setAlert'), (res.body && res.body.error) || 'Could not save.');
      }
    });
  });

  $('pwForm').addEventListener('submit', function (e) {
    e.preventDefault();
    hide($('pwAlert'));
    hide($('pwOk'));

    api('/change-password', {
      method: 'POST',
      body: {
        currentPassword: $('pw_current').value,
        newPassword: $('pw_new').value
      }
    }).then(function (res) {
      if (res.body && res.body.ok) {
        $('pwForm').reset();
        flash($('pwOk'), 'Password updated.');
      } else {
        show($('pwAlert'), (res.body && res.body.error) || 'Could not update password.');
      }
    });
  });
})();
