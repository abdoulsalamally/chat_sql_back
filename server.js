require('dotenv').config();
const express = require('express');
const morgan = require('morgan');
const cors = require('cors');
const mysql2 = require('mysql2');
const { GoogleGenerativeAI } = require("@google/generative-ai");
const { Client } = require('pg');
const { Sequelize } = require('sequelize');
const { getQuery } = require('./src/service/openai');
const { validateAndCorrectQuery } = require('./src/service/queryValidator');
const { ConvertTextToSpeech } = require('./src/service/TextToSpeech');

// Create Express application
const app = express();
app.use(morgan('dev'));
app.use(express.json());
app.use(cors({
  origin: "*"
}));

// Set the port number for the server
const PORT = process.env.PORT;

// Remove TypeScript interfaces and types
// ...rest of your code without TypeScript types...

async function testDbConnection(uri) {
  const sequelize = new Sequelize(uri);
  try {
    await sequelize.authenticate();
    await sequelize.close();
    return true;
  } catch (error) {
    console.error('Database connection failed:', error);
    return false;
  }
}

async function testDbConnectionMySql(uri) {
  const sequelize = new Sequelize({
    dialect: 'mysql',
    dialectModule: mysql2,
    host: uri.host,
    port: uri.port || 3306,
    username: uri.username,
    password: uri.password || '',
    database: uri.database,
    dialectOptions: {
      connectTimeout: 60000,
      timezone: '+00:00'
    },
    logging: console.log,
    pool: {
      max: 5,
      min: 0,
      acquire: 30000,
      idle: 10000
    },
    retry: {
      max: 3
    }
  });

  try {
    await sequelize.authenticate();
    await sequelize.close();
    return { success: true };
  } catch (error) {
    console.error('Database connection failed:', error);
    return { 
      success: false, 
      error: error instanceof Error ? error.message : "Failed to connect to database"
    };
  }
}

// ...rest of your code without TypeScript types...

app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});