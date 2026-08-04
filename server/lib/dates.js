'use strict';

/**
 * Date helpers for the frozen production/shipment dates.
 *
 * Dates are computed ONCE, when a serial is uploaded, and stored. They never
 * shift afterwards: a serial uploaded on 2026-08-05 always shows production
 * 2026-06-05 and shipment 2026-07-05, no matter when the customer looks.
 */

/** Subtract whole months, clamping to the last valid day of the target month.
 *  (31 Mar - 1 month => 28/29 Feb, not 2/3 Mar.) */
function subtractMonths(date, months) {
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();

  const target = new Date(year, month - months, 1);
  const lastDayOfTarget = new Date(
    target.getFullYear(),
    target.getMonth() + 1,
    0
  ).getDate();

  target.setDate(Math.min(day, lastDayOfTarget));
  return target;
}

/** Local-time YYYY-MM-DD (avoids the UTC shift of toISOString). */
function toISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Parse YYYY-MM-DD as a local date. Returns null if invalid. */
function parseISODate(value) {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d] = m;
  const date = new Date(Number(y), Number(mo) - 1, Number(d));
  if (
    date.getFullYear() !== Number(y) ||
    date.getMonth() !== Number(mo) - 1 ||
    date.getDate() !== Number(d)
  ) {
    return null; // e.g. 2026-02-31
  }
  return date;
}

/**
 * Derive the frozen dates for a serial being uploaded.
 * @param {Date} uploadDate      usually "now"
 * @param {number} prodMonths    months before upload for production
 * @param {number} shipMonths    months before upload for shipment
 */
function deriveDates(uploadDate, prodMonths, shipMonths) {
  return {
    date_of_production: toISODate(subtractMonths(uploadDate, prodMonths)),
    date_of_shipment: toISODate(subtractMonths(uploadDate, shipMonths))
  };
}

/** Display format for the customer-facing result, e.g. "2026-06-05". */
function formatDisplayDate(isoDate) {
  return isoDate || '';
}

/** Exact query timestamp shown to the customer, e.g. "2026-08-05 14:32:07". */
function formatDateTime(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

module.exports = {
  subtractMonths,
  toISODate,
  parseISODate,
  deriveDates,
  formatDisplayDate,
  formatDateTime
};
