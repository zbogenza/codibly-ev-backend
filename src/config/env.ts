import dotenv from 'dotenv';

dotenv.config();

const requiredEnv = ['DATABASE_URL'] as const;

for (const key of requiredEnv) {
  if (!process.env[key]) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
}

export const env = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL as string,
  carbonApiBaseUrl: process.env.CARBON_API_BASE_URL ?? 'https://api.carbonintensity.org.uk',
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
};