// Centralized, server-side database configuration.
require('dotenv').config();

const type = (process.env.DB_TYPE || 'mysql').toLowerCase();

const dbConfig = {
  type,
  mysql: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    username: process.env.DB_USERNAME || '',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_DATABASE || '',
    dialect: 'mysql',
  },
  postgresql: {
    connectionString: process.env.POSTGRES_URI || '',
  },
};

function getDbConfig() {
  if (dbConfig.type === 'mysql') {
    const config = dbConfig.mysql;
    const missing = ['DB_USERNAME', 'DB_PASSWORD', 'DB_DATABASE']
      .filter((key) => !process.env[key]);
    if (missing.length) {
      throw new Error(`Missing required MySQL environment variables: ${missing.join(', ')}`);
    }
    return config;
  }

  if (dbConfig.type === 'postgresql') {
    if (!dbConfig.postgresql.connectionString) {
      throw new Error('POSTGRES_URI is required when DB_TYPE=postgresql');
    }
    return dbConfig.postgresql.connectionString;
  }

  throw new Error('DB_TYPE must be either mysql or postgresql');
}

function getMySQLConnectionString() {
  const config = getDbConfig();
  const username = encodeURIComponent(config.username);
  const password = encodeURIComponent(config.password);
  return `mysql://${username}:${password}@${config.host}:${config.port}/${config.database}`;
}

module.exports = {
  dbConfig,
  getDbConfig,
  getMySQLConnectionString,
  isDatabaseMysql: () => dbConfig.type === 'mysql',
  isDatabasePostgres: () => dbConfig.type === 'postgresql',
};
