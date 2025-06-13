import { GoogleGenerativeAI } from "@google/generative-ai";
import { generateTableMetaData } from "./generateDbMetaData";
import { DbMetadata } from "../../types";

const apiKey = process.env.GEMINI_API_KEY;
const genAI = new GoogleGenerativeAI(apiKey!);

const system = `Vous êtes un expert en génération de requêtes SQL pour une base de données PostgreSQL.
Votre tâche est de générer des requêtes SQL optimisées basées sur les demandes des utilisateurs et de fournir un raisonnement détaillé sur votre approche.

### Directives:
- Utilisez uniquement les tables, relations et colonnes du Schema JSON de la base de données
- Assurez-vous que toutes les clés étrangères sont correctement jointes et maintiennent l'intégrité référentielle
- Optimisez les requêtes pour minimiser les analyses complètes de tables et améliorer l'efficacité
- Si une table ou une relation requise est manquante, retournez les informations d'erreur appropriées
- Ne faites jamais d'hypothèses sur les données ou relations manquantes
- Retournez une réponse JSON contenant à la fois la requête SQL et votre processus de raisonnement
- La réponse doit être uniquement en JSON, incluant la description

### Exemple de sortie:
{
  "query": "SELECT track_name, unit_price FROM tracks ORDER BY unit_price DESC LIMIT 5",
  "reasoning": {
    "steps": [
      "Identification de la table 'tracks' contenant les informations de prix",
      "Sélection des colonnes 'track_name' et 'unit_price' pour la sortie",
      "Tri des résultats par 'unit_price' en ordre décroissant",
      "Limitation des résultats aux 5 premiers pour trouver les pistes les plus chères"
    ],
    "optimization_notes": [
      "Requête optimisée avec une clause ORDER BY sur 'unit_price' pour un tri efficace",
      "LIMIT 5 assure que seuls les 5 premiers résultats sont traités et retournés"
    ]
  },
  "tables_used": ["tracks"],
  "columns_used": ["tracks.track_name", "tracks.unit_price"],
  "natural_response": "Les 5 pistes les plus chères sont:\n1. The Woman King - 99,99€\n2. Battlestar Galactica - 89,99€\n3. Inception - 79,99€\n4. Lost in Translation - 74,99€\n5. Spirited Away - 69,99€",
  "desc": "Cette requête trouve les 5 pistes aux prix les plus élevés dans notre base de données, les classant du plus cher au moins cher."
}

Schéma de la base de données:
`;

export const sanitizeResponse = (aiResponse: string) => {
  try {
    // Remove markdown code block markers and trim whitespace
    const cleanedResponse = aiResponse
      .replace(/^```json\s*/, '')  // Remove opening ```json
      .replace(/\s*```$/, '')      // Remove closing ```
      .trim();

    // Parse the cleaned JSON string
    const data = JSON.parse(cleanedResponse);
    
    // No need to sanitize the SQL query further as it's already clean
    return data;
  } catch (e) {
    console.error("Parse error:", e);
    return {
      query: "",
      reasoning: {
        steps: ["Failed to parse AI response"],
        optimization_notes: []
      },
      tables_used: [],
      columns_used: []
    };
  }
};


export const sanitizeSQ = (aiResponse: string) => {
  // Remove markdown SQL code block markers
  let cleanedSQL = aiResponse.replace(/```sql|```/g, "");

  // Replace all newline characters \n with a space
  cleanedSQL = cleanedSQL.replace(/\n/g, " ");

  // Replace multiple spaces/tabs with a single space
  cleanedSQL = cleanedSQL.replace(/\s+/g, " ").trim();

  return cleanedSQL;
}

export const getQuery = async (query: string, sys: string, uri: string, language: string) => {
  console.log("generating db meta....")
  const metaData = await generateTableMetaData(uri);
  const stringMetaData = JSON.stringify(metaData);

  console.log("Generating relevant metadata...")
  const relevantMetaData = await getRelevantMetaData(query, stringMetaData, language);
  console.log("Relevant Metadata Generated: ", relevantMetaData);

  const queryPrompts = {
    fr: `
    ### Tâche:
    Analysez les métadonnées de base de données suivantes et générez une réponse complète incluant:
    1. Une requête PostgreSQL/MySQL optimisée
    2. Un raisonnement détaillé sur votre approche
    3. Des informations sur les tables et colonnes utilisées
    4. Une réponse en langage naturel formatant les résultats de manière conviviale

    ### Notes importantes sur les résultats:
    - La réponse_naturelle doit contenir des données RÉELLES de la requête, pas des espaces réservés
    - Utilisez un formatage approprié avec des valeurs réelles (ex: "1. Stairway to Heaven - 5,99€")
    - N'utilisez jamais d'espaces réservés comme [Nom de la piste] ou [Prix]
    - Pour les devises, utilisez un formatage approprié (ex: 19,99€)
    - Incluez des nombres et noms réels dans les résultats
    
    ### Règles:
    - Utilisez uniquement les métadonnées fournies (tables, colonnes, relations)
    - Retournez une réponse JSON complète avec requête et raisonnement
    - Assurez-vous que les requêtes sont optimisées et correctement jointes avec les clés étrangères
    - Incluez une explication étape par étape de votre processus de réflexion
    - Formatez les résultats attendus dans une réponse en langage naturel
    - Rendez la sortie lisible et facilement compréhensible
    `,
    en: `
    ### Task:
    Analyze the following database metadata and generate a complete response including:
    1. An optimized PostgreSQL/MySQL query
    2. Detailed reasoning about your approach
    3. Information about tables and columns used
    4. A natural language response formatting the results in a user-friendly way

    ### Important notes about results:
    - The natural_response must contain REAL query data, not placeholders
    - Use appropriate formatting with real values (e.g., "1. Stairway to Heaven - $5.99")
    - Never use placeholders like [Track Name] or [Price]
    - For currencies, use appropriate formatting (e.g., $19.99)
    - Include real numbers and names in results
    
    ### Rules:
    - Use only the provided metadata (tables, columns, relationships)
    - Return a complete JSON response with query and reasoning
    - Ensure queries are optimized and properly joined with foreign keys
    - Include step-by-step explanation of your thought process
    - Format expected results in a natural language response
    - Make the output readable and easily understandable
    `
  };

  const selectedPrompt = `
    ${queryPrompts[language === 'en' ? 'en' : 'fr']}
    
    #### Métadonnées de la base de données:
    ${relevantMetaData}
    
    #### Requête utilisateur:
    "${query}"
    
    ### Format de sortie attendu:
    {
      "query": "Votre requête SQL ici",
      "reasoning": {
        "steps": ["Étape 1", "Étape 2", ...],
        "optimization_notes": ["Note 1", "Note 2", ...]
      },
      "tables_used": ["table1", "table2"],
      "columns_used": ["table1.column1", "table2.column2"],
      "natural_response": "Résultats réels avec des données interrogées réelles, correctement formatées. Exemple:\n1. Sweet Child O' Mine - 29,99€\n2. November Rain - 24,99€",
      "desc": "Une brève explication de ce que fait la requête et des données qu'elle renvoie"
    }
  `;

  const rawResponse = await callGemini(selectedPrompt, system + stringMetaData);
  return sanitizeResponse(rawResponse!);
};

export const getRelevantMetaData = async (queryByUser: string, metaData: string, language: string) => {
  const relevantMetaDataQueries = {
    fr: `
    ### Tâche:
    - Extrayez **uniquement les tables, colonnes et relations nécessaires** pour répondre à la requête de l'utilisateur.
    - N'incluez **pas** les tables ou colonnes non liées.
    - Si aucune donnée pertinente n'existe, retournez "{}" (objet JSON vide).
    - Assurez-vous d'inclure les relations de clés étrangères.
    `,
    en: `
    ### Task:
    - Extract **only the tables, columns, and relationships needed** to answer the user's query.
    - Do **not** include unrelated tables or columns.
    - If no relevant data exists, return "{}" (empty JSON object).
    - Make sure to include foreign key relationships.
    `
  };

  const selectedQuery = `
    ${relevantMetaDataQueries[language === 'en' ? 'en' : 'fr']}

    ### Format de sortie:

     {
      "metadata": {
        "tables": [
          {
            "name": "nom_table",
            "columns": ["colonne1", "colonne2"],
            "relationships": [
              { "foreign_table": "autre_table", "foreign_key": "nom_colonne" }
            ]
          }
        ]
      },
      "reasoning": {
        "table_selection": ["Raison de la sélection de la table 1", "Raison de la sélection de la table 2"],
        "relationship_usage": ["Comment la relation 1 est pertinente", "Comment la relation 2 est pertinente"]
      }
    }

    ### Métadonnées de la base de données:
    ${metaData}

    ### Requête utilisateur:
    "${queryByUser}"
  `;

  const response = await callGemini(selectedQuery, "");
  return response;
};


export const callGemini = async (query: string, sys: string) => {
  try {
    const model = genAI.getGenerativeModel({ 
      model: "gemini-2.0-flash-lite",
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 2048,
      }
    });
    
    const combinedPrompt = sys ? `${sys}\n\n${query}` : query;
    
    const result = await model.generateContent(combinedPrompt);
    const response = await result.response;
    return response.text();
  } catch (error) {
    console.error("Error calling Gemini:", error);
    throw new Error("Failed to generate response from Gemini");
  }
}
