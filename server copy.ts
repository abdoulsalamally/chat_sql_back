import dotenv from 'dotenv';
dotenv.config();
// Import the 'express' module
import express from 'express';
import morgan from 'morgan';
import cors from 'cors';
import mysql2 from 'mysql2';
import { GoogleGenerativeAI } from "@google/generative-ai";

import { getQuery } from './src/service/openai';
import { validateAndCorrectQuery } from './src/service/queryValidator';
import { Sequelize } from 'sequelize';

// First, add this interface at the top of the file
interface MySQLConfig {
  dialect: 'mysql';
  username: string;
  password?: string;
  host: string;
  port?: number;
  database: string;
}

// Create an Express application
const app = express();
app.use(morgan('dev'));
app.use(express.json())
app.use(cors({
  origin: "*"
}))

// Set the port number for the server
const PORT = process.env.PORT;

// Define a route for the root path ('/')
app.post('/api/getResult', async (req, res) => {
  let sequelize;
  try {
    const { query, uri }: { query: string; uri: string | MySQLConfig } = req.body;

    // Convert MySQL config to connection string if needed
    const connectionString = typeof uri === 'object' && uri.dialect === 'mysql'
      ? `mysql://${uri.username}:${uri.password}@${uri.host}:${uri.port || 3306}/${uri.database}`
      : uri;

    // Create Sequelize instance
    if (typeof uri === 'object' && uri.dialect === 'mysql') {
      sequelize = new Sequelize({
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
        logging: false
      });
    } else if (typeof uri === 'string') {
      sequelize = new Sequelize(uri);
    } else {
      throw new Error('Invalid connection configuration');
    }

    // Test connection before proceeding
    await sequelize.authenticate();

    // Now pass the connection string to getQuery
    const resp = await getQuery(query, "", connectionString);
    
    if (!resp || !resp.query) {
      await sequelize.close();
      return res.json({ data: null });
    }

    // Validate and potentially correct the query
    const validationResult = await validateAndCorrectQuery(resp.query, sequelize);
    
    if (!validationResult.isValid) {
      await sequelize.close();
      return res.status(400).json({ 
        error: validationResult.error,
        data: null 
      });
    }

    // Use the corrected query if available, otherwise use the original
    const queryToExecute = validationResult.correctedQuery || resp.query;
    
    // Execute the query
    const data = await sequelize.query(queryToExecute);
    const naturalResponse = await getNaturalResponse(data[0], queryToExecute);
    await sequelize.close();
    
    return res.status(200).json({
      data: data[0],
      info: {
        ...resp,
        natural_response: naturalResponse
      }
    });

  } catch (err) {
    console.error("Error in getResult:", err);
    if (sequelize) {
      await sequelize.close();
    }
    res.status(401).json({
      err: err instanceof Error ? err.message : "Invalid Prompt or Database Connection"
    });
  }
});

app.post('/api/testConnection', async (req, res) => {
  try {
    const { uri } = req.body;
    if(!uri) {
      res.status(401).json({
        "connection": false
      })
    }
    const conn = await testDbConnection(uri);
    res.status(200).json({
      "connection": conn
    })
  } catch (error) {
    res.status(401).json({
      "connection": false
    })
  }
})

app.post('/api/testConnection_mysql', async (req, res) => {
  try {
    const { uri } = req.body;
    
    // Update validation to not require password
    if (!uri || !uri.username || !uri.host || !uri.database) {
      return res.status(400).json({
        connection: false,
        error: "Missing required connection parameters"
      });
    }

    const conn = await testDbConnectionMySql(uri);
    return res.status(200).json({
      connection: conn.success,
      error: conn.error
    });
  } catch (error) {
    return res.status(500).json({
      connection: false,
      error: error instanceof Error ? error.message : "Unknown error occurred"
    });
  }
});


async function testDbConnection(uri: string): Promise<boolean> {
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

async function testDbConnectionMySql(uri: {
  username: string;
  password?: string;  // Make password optional
  host: string;
  port?: number;
  database: string;
}): Promise<{ success: boolean; error?: string }> {
  const sequelize = new Sequelize({
    dialect: 'mysql',
    dialectModule: mysql2,
    host: uri.host,
    port: uri.port || 3306,
    username: uri.username,
    password: uri.password || '',  // Use empty string if password is not provided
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

// Add this function after your imports
async function getNaturalResponse(queryResults: any[], sqlQuery: string) {
  try {
    if (!process.env.GEMINI_API_KEY) {
      throw new Error("GEMINI_API_KEY is not set in environment variables");
    }

    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash-lite" });

  const prompt = `Given this SQL query: "${sqlQuery}" 
    and its results: ${JSON.stringify(queryResults, null, 2)},
    please provide a natural language summary of what the data shows. 
    
    Format your response as follows:
    - List key data points directly
    - Use bullet points for main findings
    - Include numbers/quantities
    - Highlight top items/values
    - Mention any significant patterns

    Keep response brief and start directly with facts. No introductory sentences..
    If the query returns no results, respond with "No data found for the given query.
    If the query is invalid or returns an error, respond with "Invalid query or database connection error.
    ".
    `;

    const result = await model.generateContent(prompt);
    const response = await result.response;
    
    if (!response.text()) {
      throw new Error("Empty response from Gemini API");
    }
    
    return response.text();
  } catch (error) {
    console.error("Error in getNaturalResponse:", error);
    return `Unable to generate natural language response: ${error instanceof Error ? error.message : 'Unknown error'}`;
  }
}

// Start the server and listen on the specified port
app.listen(PORT, () => {
  // Log a message when the server is successfully running
  console.log(`Server is running on http://localhost:${PORT}`);
});