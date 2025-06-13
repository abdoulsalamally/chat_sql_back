import dotenv from 'dotenv';
dotenv.config();
// Import the 'express' module
import express from 'express';
import morgan from 'morgan';
import cors from 'cors';
import mysql2 from 'mysql2';
import { GoogleGenerativeAI } from "@google/generative-ai";
import { Client } from 'pg';

import { getQuery } from './src/service/openai';
import { validateAndCorrectQuery } from './src/service/queryValidator';
import { Sequelize } from 'sequelize';
import { ConvertTextToSpeech } from './src/service/TextToSpeech';


interface TextToSpeechRequest {
  text: string;
  language: string;
}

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


// Backend endpoint (Node.js/Express)
app.post('/api/getTables', async (req, res) => {
  try {
    const { uri } = req.body;
    
    if (typeof uri === 'string') {
      // PostgreSQL handling
      const client = new Client({
        connectionString: uri
      });
      
      await client.connect();
      
      const result = await client.query(`
        SELECT table_name 
        FROM information_schema.tables 
        WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
        ORDER BY table_name;
      `);
      
      await client.end();
      
      res.json({ 
        tables: result.rows.map(row => row.table_name)
      });
      
    } else {
      // MySQL handling
      const connection = await mysql2.createConnection({
        host: uri.host,
        user: uri.username,
        password: uri.password,
        database: uri.database,
        port: uri.port
      }).promise();

      const [rows] = await connection.execute<mysql2.RowDataPacket[]>(`
        SELECT table_name 
        FROM information_schema.tables 
        WHERE table_schema = ?
        AND table_type = 'BASE TABLE'
        ORDER BY table_name;
      `, [uri.database]);
      
      await connection.end();
      
      // Convert column names to lowercase to match PostgreSQL style
      const tables = rows.map(row => {
        // Handle case-sensitivity issues
        const tableName = row.TABLE_NAME || row.table_name;
        return tableName;
      }).filter(Boolean); // Remove any null/undefined values
      
      res.json({ tables });
    }
  } catch (error) {
    console.error('Error fetching tables:', error);
    res.status(500).json({ 
      error: error instanceof Error ? error.message : 'Failed to fetch tables',
      details: error instanceof Error && 'sqlMessage' in error ? error.sqlMessage : ''
    });
  }
});

app.post('/api/text-to-speech', async (req, res) => {
    try {
        const { text,language } = req.body;
        
        if (!text) {
            return res.status(400).json({ 
                error: 'Text is required' 
            });
        }

        const result = await ConvertTextToSpeech(text,language);
        
        if (!result.audioBuffer) {
            return res.status(500).json({ 
                error: 'Failed to generate audio' 
            });
        }

        // Set appropriate headers for audio file download
        res.set({
            'Content-Type': 'audio/mpeg',
            'Content-Length': result.audioBuffer.length,
            'Content-Disposition': 'attachment; filename="speech.mp3"',
            'X-Text-Truncated': result.truncated,
            'X-Original-Length': result.originalLength,
            'X-Truncated-Length': result.truncatedLength
        });

        // Send the buffer directly
        res.send(result.audioBuffer);

    } catch (error) {
        console.error('Text-to-speech error:', error);
        res.status(500).json({ 
            error: error instanceof Error ? error.message : 'Failed to convert text to speech' 
        });
    }
});

// Define a route for the root path ('/')
app.post('/api/getResult', async (req, res) => {
  let sequelize;
  try {
    const { query, uri, language } = req.body;
    
    // Debug log
    console.log('Received query:', query);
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
    const resp = await getQuery(query, "", connectionString, language);
    
    if (!resp || !resp.query) {
      await sequelize.close();
      return res.json({ data: null });
    }

    // Validate and potentially correct the query
    const validationResult = await validateAndCorrectQuery(resp.query, sequelize);
    
    // Log validation result
    console.log('Validation result:', validationResult);
    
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
    const naturalResponse = await getNaturalResponse(data[0], queryToExecute, language);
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

//````````````````````````TESTING API`````````````````````````````````````
app.get("/", (req, res) => {
    res.send("Welcome to ChatSQL backend");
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
async function getNaturalResponse(queryResults: any[], sqlQuery: string, language: string) {
  try {
    if (!process.env.GEMINI_API_KEY) {
      throw new Error(language === 'en' 
        ? "GEMINI_API_KEY is not set in environment variables"
        : "GEMINI_API_KEY n'est pas défini dans les variables d'environnement"
      );
    }

    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash-lite" });

    const prompts = {
      fr: `Analysez cette requête SQL : "${sqlQuery}"
      et ces résultats : ${JSON.stringify(queryResults, null, 2)}

      Instructions de formatage :
      1. Si les résultats contiennent une liste d'employés ou de personnes :
         - Présentez chaque personne sur une nouvelle ligne numérotée
         - Incluez toutes les informations pertinentes (nom, poste, département, etc.)
         - Format exemple : "1. [Nom] - [Poste] (Département: [Dept])"
         - Eviter d'etre technique, utilisez un langage naturel simple sans toute fois expliquer ce que la requete SQL fait.

      2. Pour les autres types de données :
         - Listez directement les points de données clés
         - Utilisez des puces pour les principales conclusions
         - Incluez les nombres/quantités
         - Mettez en évidence les éléments/valeurs les plus importants
         - Mentionnez les tendances significatives
         - Eviter d'etre technique, utilisez un langage naturel simple

      3. Règles générales :
         - Listez TOUS les résultats, ne pas résumer si moins de 50 entrées
         - Utilisez un format clair et lisible
         - Préservez toutes les valeurs numériques exactes
         - Incluez toutes les informations des colonnes importantes
         - Eviter d'etre technique, utilisez un langage naturel simple

      Si aucun résultat : "Aucune donnée trouvée."
      Si erreur : "Erreur dans l'exécution de la requête."`,

      en: `Analyze this SQL query: "${sqlQuery}"
      and these results: ${JSON.stringify(queryResults, null, 2)}

      Formatting instructions:
      1. If results contain a list of employees or people:
         - Present each person on a new numbered line
         - Include all relevant information (name, position, department, etc.)
         - Example format: "1. [Name] - [Position] (Department: [Dept])"
         - Avoid being technical, use simple natural language without explaining what the SQL query does.

      2. For other types of data:
         - List key data points directly
         - Use bullets for main findings
         - Include numbers/quantities
         - Highlight important elements/values
         - Mention significant trends
         - Avoid being technical, use simple natural language

      3. General rules:
         - List ALL results, don't summarize if less than 50 entries
         - Use clear and readable format
         - Preserve all exact numerical values
         - Include all important column information
         - Avoid being technical, use simple natural language

      If no results: "No data found."
      If error: "Error in query execution."`
    };

    const prompt = prompts[language === 'en' ? 'en' : 'fr'];
    const result = await model.generateContent(prompt);
    const response = await result.response;
    
    if (!response.text()) {
      throw new Error(language === 'en' 
        ? "Empty response from Gemini API"
        : "Réponse vide de l'API Gemini"
      );
    }
    
    return response.text();
  } catch (error) {
    console.error("Error in getNaturalResponse:", error);
    return language === 'en'
      ? `Unable to generate natural language response: ${error instanceof Error ? error.message : 'Unknown error'}`
      : `Impossible de générer une réponse en langage naturel: ${error instanceof Error ? error.message : 'Erreur inconnue'}`;
  }
}

// Function to generate table metadata for both PostgreSQL and MySQL
async function generateTableMetaData(uri: string | MySQLConfig) {
  try {
    if (typeof uri === 'string') {
      // PostgreSQL handling
      const client = new Client({ connectionString: uri });
      await client.connect();
      
      const result = await client.query(`
        SELECT 
          table_name,
          column_name,
          data_type,
          is_nullable
        FROM information_schema.columns 
        WHERE table_schema = 'public'
        ORDER BY table_name, ordinal_position;
      `);
      
      await client.end();
      
      return result.rows;
    } else {
      // MySQL handling
      const connection = await mysql2.createConnection({
        host: uri.host,
        user: uri.username,
        password: uri.password || '',
        database: uri.database,
        port: uri.port || 3306
      }).promise();

      const [rows] = await connection.execute<mysql2.RowDataPacket[]>(`
        SELECT 
          table_name,
          column_name,
          data_type,
          is_nullable
        FROM information_schema.columns 
        WHERE table_schema = ?
        ORDER BY table_name, ordinal_position;
      `, [uri.database]);
      
      await connection.end();
      return rows;
    }
  } catch (error) {
    console.error('Error generating table metadata:', error);
    throw error;
  }
}

// Update the getSuggestions endpoint
app.post('/api/getSuggestions', async (req, res) => {
  try {
    const { uri, language } = req.body;
    
    const metaData = await generateTableMetaData(uri);
    
    if (!process.env.GEMINI_API_KEY) {
      throw new Error("GEMINI_API_KEY is not set in environment variables");
    }

    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash-lite" });

    // Define prompts for both languages
    const prompts = {
      en: `
        As a SQL assistant, analyze this database schema and generate 5 relevant questions.

        Database Schema:
        ${JSON.stringify(metaData, null, 2)}

        Instructions:
        - Generate natural and simple questions
        - Use table relationships to get complete descriptions
        - Avoid questions that would only return IDs as results
        - Prefer questions that combine information from multiple tables
        - Make sure to include names, descriptions, and relevant details in queries
        - Include questions about aggregations (sums, averages, etc.)
        - Include questions about rankings or trends
        - Avoid technical SQL terms
        - Questions must be in English

        Rules for more descriptive results:
        - Always include description/name columns with IDs
        - Suggest questions that use JOINS to get associated details
        - Consider parent-child relationships between tables
        - Include questions that combine quantitative and qualitative information

        Question format:
        - Each question should start with a relevant emoji:
          * 💰 for sales/revenue questions (with product/service details)
          * 📊 for statistics/trends (including descriptions and context)
          * 👥 for customer/employee questions (with names and details)
          * 📈 for performance/growth (with complete descriptions)
          * 🏆 for rankings/tops (including all relevant details)

        Example good questions:
        - "👥 What are the names and contacts of our most loyal customers?"
        - "🏆 What are the best-selling products with their names and descriptions?"
        - "💰 What is the revenue by product category (with category names)?"

        Reply ONLY with a valid JSON object in this exact format:
        {
          "suggestions": [
            "💰 Complete question with details",
            "📊 Question with context",
            "👥 Question about people with names",
            "📈 Question about growth with descriptions",
            "🏆 Question about tops with details"
          ]
        }

        DO NOT include markdown formatting, backticks, or other special characters.
        DO NOT include explanations or additional text.
        ONLY the JSON object with emojis at the start of each question.`,
      fr: `
        En tant qu'assistant SQL, analysez ce schéma de base de données et générez 5 questions pertinentes.

        Schéma de la base de données:
        ${JSON.stringify(metaData, null, 2)}

        Instructions:
        - Générez des questions naturelles et simples
        - Utilisez les relations entre les tables pour obtenir des descriptions complètes
        - Évitez les questions qui donneraient uniquement des IDs comme résultats
        - Privilégiez les questions qui combinent les informations de plusieurs tables
        - Assurez-vous d'inclure les noms, descriptions et détails pertinents dans les requêtes
        - Incluez des questions sur les agrégations (sommes, moyennes, etc.)
        - Incluez des questions sur les classements ou les tendances
        - Évitez les termes techniques SQL
        - Les questions doivent être en français

        Règles pour des résultats plus descriptifs:
        - Toujours inclure les colonnes de description/nom avec les IDs
        - Suggérer des questions qui utilisent des JOINS pour obtenir les détails associés
        - Penser aux relations parent-enfant entre les tables
        - Inclure des questions qui combinent informations quantitatives et qualitatives

        Format des questions:
        - Chaque question doit commencer par un emoji pertinent:
          * 💰 pour les questions liées aux ventes/revenus (avec détails des produits/services)
          * 📊 pour les statistiques/tendances (incluant descriptions et contexte)
          * 👥 pour les questions sur les clients/employés (avec noms et détails)
          * 📈 pour les performances/croissance (avec descriptions complètes)
          * 🏆 pour les classements/tops (incluant tous les détails pertinents)

        Exemple de bonnes questions:
        - "👥 Quels sont les noms et contacts de nos clients les plus fidèles?"
        - "🏆 Quels sont les produits les plus vendus avec leurs noms et descriptions?"
        - "💰 Quel est le chiffre d'affaires par catégorie de produits (avec noms des catégories)?"

        Répondez UNIQUEMENT avec un objet JSON valide dans ce format exact:
        {
          "suggestions": [
            "💰 Question complète avec détails",
            "📊 Question avec contexte",
            "👥 Question sur les personnes avec noms",
            "📈 Question sur la croissance avec descriptions",
            "🏆 Question sur les tops avec détails"
          ]
        }

        NE PAS inclure de formatage markdown, de backticks, ou d'autres caractères spéciaux.
        NE PAS inclure d'explications ou de texte supplémentaire.
        SEULEMENT l'objet JSON avec les emojis au début de chaque question.`
    };

    const prompt = prompts[language === 'en' ? 'en' : 'fr'];
    const result = await model.generateContent(prompt);
    const response = await result.response;
    
    if (!response.text()) {
      throw new Error(language === 'en' ? "Empty response from Gemini API" : "Réponse vide de l'API Gemini");
    }

    // Clean the response text before parsing
    const cleanedResponse = response.text()
      .replace(/```json\s*/, '')
      .replace(/```\s*$/, '')
      .trim();

    try {
      const suggestions = JSON.parse(cleanedResponse);
      return res.status(200).json(suggestions);
    } catch (parseError) {
      console.error("JSON parsing error:", parseError);
      return res.status(500).json({
        error: language === 'en' ? "Error in response format" : "Erreur de format dans la réponse",
        rawResponse: cleanedResponse
      });
    }

  } catch (error) {
    console.error("Error in getSuggestions:", error);
    return res.status(500).json({
      error: error instanceof Error ? error.message : 
        (language === 'en' ? "Error generating suggestions" : "Erreur lors de la génération des suggestions"),
    });
  }
});

// Start the server and listen on the specified port
app.listen(PORT, () => {
  // Log a message when the server is successfully running
  console.log(`Server is running on http://localhost:${PORT}`);
});