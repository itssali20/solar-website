'use strict';

/**
 * Optional demo data:  npm run seed
 * Inserts a handful of sample serial numbers so you can click around before
 * loading real data. Safe to re-run — existing serials are left alone.
 */

const { db, getSettings } = require('./lib/db');
const { deriveDates } = require('./lib/dates');

const SAMPLES = [
  'CS6R410MS0001',
  'CS6R410MS0002',
  'CS6R410MS0003',
  'CS7L540MS0001',
  'CS7L540MS0002'
];

const settings = getSettings();
const dates = deriveDates(
  new Date(),
  Number(settings.production_offset_months),
  Number(settings.shipment_offset_months)
);

const stmt = db.prepare(`
  INSERT OR IGNORE INTO modules
    (serial_number, module_type, module_grade, ship_to_country,
     importer_name, date_of_production, date_of_shipment)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);

let added = 0;
const tx = db.transaction(() => {
  for (const serial of SAMPLES) {
    const info = stmt.run(
      serial,
      settings.module_type,
      settings.module_grade,
      settings.ship_to_country,
      settings.importer_name,
      dates.date_of_production,
      dates.date_of_shipment
    );
    added += info.changes;
  }
});
tx();

console.log(`Seeded ${added} sample serial number(s).`);
console.log('Try one on the customer page:', SAMPLES[0]);
db.close();
