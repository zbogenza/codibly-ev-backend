import { pool } from './pool';

const INITIAL_CHARGERS = [
  { code: 'LDN-01', name: 'Victoria Station Rapid', location: 'London, UK', powerKw: 150 },
  { code: 'MAN-02', name: 'Piccadilly Hub Charger', location: 'Manchester, UK', powerKw: 50 },
  { code: 'EDI-03', name: 'Haymarket EV Point', location: 'Edinburgh, UK', powerKw: 120 },
  { code: 'BRS-04', name: 'Temple Meads Fast', location: 'Bristol, UK', powerKw: 75 },
];

async function seedChargers() {
  for (const charger of INITIAL_CHARGERS) {
    await pool.query(
      `
      INSERT INTO chargers (code, name, location, power_kw)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (code) DO NOTHING
      `,
      [charger.code, charger.name, charger.location, charger.powerKw]
    );
  }
  console.log('Charger seeding completed.');
  await pool.end();
}

seedChargers().catch((err) => {
  console.error('Seeding failed:', err);
  process.exit(1);
});