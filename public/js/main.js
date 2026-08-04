(function () {
  'use strict';

  var form     = document.getElementById('authForm');
  var serial   = document.getElementById('serialNumber');
  var captIn   = document.getElementById('captchaInput');
  var submitBtn = document.getElementById('submitBtn');
  var alertBox = document.getElementById('formAlert');
  var result   = document.getElementById('result');
  var captcha  = new Captcha(document.getElementById('captchaCanvas'));

  var FIELDS = [
    ['Serial Number',      'serialNumber'],
    ['Module Type',        'moduleType'],
    ['Module Grade',       'moduleGrade'],
    ['Ship to Country',    'shipToCountry'],
    ["Importer's Name",    'importerName'],
    ['Date of Production', 'dateOfProduction'],
    ['Date of Shipment',   'dateOfShipment'],
    ['Query Date',         'queryDate'],
    ['Query Times',        'queryTimes']
  ];

  function showAlert(message, kind) {
    alertBox.textContent = message;
    alertBox.className = 'alert alert--' + (kind || 'error');
    alertBox.hidden = false;
  }

  function clearAlert() {
    alertBox.hidden = true;
    alertBox.textContent = '';
  }

  function hideResult() {
    result.hidden = true;
    result.innerHTML = '';
  }

  function renderResult(data) {
    var rows = FIELDS.map(function (pair) {
      var tr = document.createElement('tr');
      var th = document.createElement('th');
      var td = document.createElement('td');
      th.textContent = pair[0];
      // textContent (not innerHTML) — values come from the database.
      td.textContent = data[pair[1]] === undefined ? '' : String(data[pair[1]]);
      tr.appendChild(th);
      tr.appendChild(td);
      return tr;
    });

    var heading = document.createElement('h2');
    heading.className = 'result__title';
    heading.textContent = 'Module Information';

    var table = document.createElement('table');
    table.className = 'result__table';
    var tbody = document.createElement('tbody');
    rows.forEach(function (r) { tbody.appendChild(r); });
    table.appendChild(tbody);

    var note = document.createElement('p');
    note.className = 'result__note';
    note.textContent =
      'This module is a genuine Canadian Solar product registered in our system.';

    result.innerHTML = '';
    result.appendChild(heading);
    result.appendChild(table);
    result.appendChild(note);
    result.hidden = false;
    result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function setLoading(isLoading) {
    submitBtn.disabled = isLoading;
    submitBtn.textContent = isLoading ? 'Checking…' : 'Submit';
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    clearAlert();
    hideResult();

    var serialValue = serial.value.trim();
    var codeValue   = captIn.value.trim();

    if (!serialValue) {
      showAlert('Please input the product serial number.');
      serial.focus();
      return;
    }
    if (!codeValue) {
      showAlert('Please input the verification code.');
      captIn.focus();
      return;
    }

    setLoading(true);

    fetch('/api/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ serialNumber: serialValue, captcha: codeValue })
    })
      .then(function (r) {
        return r.json().then(function (body) {
          return { status: r.status, body: body };
        });
      })
      .then(function (res) {
        var body = res.body || {};

        // Every submission consumes its captcha, so always get a fresh one.
        if (body.refreshCaptcha !== false) {
          captcha.refresh();
          captIn.value = '';
        }

        if (!body.ok) {
          showAlert(body.error || 'Something went wrong. Please try again.');
          return;
        }
        if (!body.found) {
          showAlert(
            body.message || 'No record found for this serial number.',
            'warn'
          );
          return;
        }

        renderResult(body.data);
      })
      .catch(function () {
        showAlert('Could not reach the server. Please check your connection.');
        captcha.refresh();
        captIn.value = '';
      })
      .finally(function () {
        setLoading(false);
      });
  });
})();
