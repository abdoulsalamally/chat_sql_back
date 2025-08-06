// db.js - Centralized database configuration
require('dotenv').config();

const dbConfig = {
  // Choose your database type: 'mysql' or 'postgresql'
  type: 'mysql', // or 'postgresql'
  
  // MySQL Configuration
  mysql: {
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || 3306,
    username: process.env.DB_USERNAME || 'ai',
    password: process.env.DB_PASSWORD || 'N*OSukif5FLhYx_@',
    database: process.env.DB_DATABASE || 'cra_mediabox',
    dialect: 'mysql'
  },
  
  // PostgreSQL Configuration
  postgresql: {
    connectionString: process.env.POSTGRES_URI || 'postgresql://username:password@localhost:5432/database_name'
  }
};

// Get the active database configuration
function getDbConfig() {
  if (dbConfig.type === 'mysql') {
    return dbConfig.mysql;
  } else if (dbConfig.type === 'postgresql') {
    return dbConfig.postgresql.connectionString;
  } else {
    throw new Error('Invalid database type specified in db.js');
  }
}

// Get connection string for MySQL
function getMySQLConnectionString() {
  const config = dbConfig.mysql;
  return `mysql://${config.username}:${config.password}@${config.host}:${config.port}/${config.database}`;
}

module.exports = {
  dbConfig,
  getDbConfig,
  getMySQLConnectionString,
  isDatabaseMysql: () => dbConfig.type === 'mysql',
  isDatabasePostgres: () => dbConfig.type === 'postgresql'
};