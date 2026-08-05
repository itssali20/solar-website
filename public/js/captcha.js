/**
 * Captcha renderer.
 *
 * The server owns the answer: it issues glyphs via GET /api/captcha and keeps
 * the real code in the session. This file only draws what it is given, so the
 * answer is never validated in the browser.
 */
(function (global) {
  'use strict';

  var COLORS = ['#E31E24', '#1E7BE0', '#12A150', '#7B2FD0', '#E08A00', '#00A2B5', '#D0007A'];

  function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function pick(arr) {
    return arr[randInt(0, arr.length - 1)];
  }

  function Captcha(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.glyphs = [];

    var self = this;
    canvas.addEventListener('click', function () { self.refresh(); });

    // The canvas is displayed much smaller on phones than its default backing
    // store, which blurs the glyphs. Re-sync the two on load and on resize.
    this.syncSize();
    window.addEventListener('resize', function () {
      self.syncSize();
      self.draw();
    });

    this.refresh();
  }

  /** Match the backing store to the CSS box (times device pixel ratio). */
  Captcha.prototype.syncSize = function () {
    var rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    var dpr = window.devicePixelRatio || 1;
    var w = Math.round(rect.width * dpr);
    var h = Math.round(rect.height * dpr);

    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  };

  /** Fetch a fresh code from the server and draw it. */
  Captcha.prototype.refresh = function () {
    var self = this;
    return fetch('/api/captcha', { credentials: 'same-origin' })
      .then(function (r) {
        if (!r.ok) throw new Error('captcha request failed: ' + r.status);
        return r.json();
      })
      .then(function (data) {
        self.glyphs = (data && data.glyphs) || [];
        self.syncSize();
        self.draw();
      })
      .catch(function () {
        self.drawMessage('tap to retry');
      });
  };

  /** Visible fallback so a failed request never leaves an empty box. */
  Captcha.prototype.drawMessage = function (msg) {
    var ctx = this.ctx;
    var w = this.canvas.width;
    var h = this.canvas.height;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#F4F4F4';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#B00020';
    ctx.font = Math.max(9, h * 0.26) + 'px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(msg, w / 2, h / 2);
  };

  Captcha.prototype.draw = function () {
    var ctx = this.ctx;
    var w = this.canvas.width;
    var h = this.canvas.height;
    var glyphs = this.glyphs;

    ctx.clearRect(0, 0, w, h);
    if (!glyphs.length) return;

    // Everything scales off the canvas height so the drawing stays legible
    // whether the box is 60px tall on desktop or 24px on a phone.
    var k = h / 60;

    // Faint background curves
    for (var c = 0; c < 4; c++) {
      ctx.beginPath();
      ctx.strokeStyle = pick(COLORS);
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = Math.max(1, 1 * k);
      ctx.moveTo(randInt(0, w * 0.3), randInt(0, h));
      ctx.bezierCurveTo(
        randInt(0, w), randInt(0, h),
        randInt(0, w), randInt(0, h),
        randInt(w * 0.7, w), randInt(0, h)
      );
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Characters
    var slot = w / (glyphs.length + 0.5);
    for (var j = 0; j < glyphs.length; j++) {
      var size = randInt(28, 38) * k;
      var x = slot * (j + 0.55);
      var y = h / 2 + randInt(-4, 6) * k;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((randInt(-28, 28) * Math.PI) / 180);
      ctx.font = size + 'px "Comic Sans MS", "Segoe Script", cursive';
      ctx.fillStyle = pick(COLORS);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(glyphs[j], 0, 0);
      ctx.restore();
    }

    // Speckle noise
    ctx.globalAlpha = 0.5;
    for (var n = 0; n < 30; n++) {
      ctx.fillStyle = pick(COLORS);
      ctx.beginPath();
      ctx.arc(randInt(0, w), randInt(0, h), Math.max(0.5, randInt(1, 2) * k), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  global.Captcha = Captcha;
})(window);
