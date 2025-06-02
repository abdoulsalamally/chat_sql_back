import { GoogleGenerativeAI } from "@google/generative-ai";
import { generateTableMetaData } from "./generateDbMetaData";
import { DbMetadata } from "../../types";

const apiKey = process.env.GEMINI_API_KEY;
const genAI = new GoogleGenerativeAI(apiKey!);

const system = `You are an expert SQL query generator for a PostgreSQL database. 
Your task is to generate optimized SQL queries based on user requests and provide detailed reasoning about your approach.

### Guidelines:
- Use only tables, relationships & columns from the Database Schema JSON
- Ensure all foreign keys are properly joined and maintain referential integrity
- Optimize queries to minimize full-table scans and improve efficiency
- If a required table or relationship is missing, return appropriate error information
- Never make assumptions about missing data or relationships
- Return a JSON response containing both the SQL query and your reasoning process
- The response should only be in JSON, including the desc

### Example Output:
{
  "query": "SELECT track_name, unit_price FROM tracks ORDER BY unit_price DESC LIMIT 5",
  "reasoning": {
    "steps": [
      "Identified the 'tracks' table contains pricing information",
      "Selected 'track_name' and 'unit_price' columns for output",
      "Sorted results by 'unit_price' in descending order",
      "Limited results to top 5 entries to find most expensive tracks"
    ],
    "optimization_notes": [
      "Query is optimized with an ORDER BY clause on 'unit_price' for efficient sorting",
      "LIMIT 5 ensures only top 5 results are processed and returned"
    ]
  },
  "tables_used": ["tracks"],
  "columns_used": ["tracks.track_name", "tracks.unit_price"],
  "natural_response": "The top 5 most expensive tracks are:\n1. The Woman King - $99.99\n2. Battlestar Galactica - $89.99\n3. Inception - $79.99\n4. Lost in Translation - $74.99\n5. Spirited Away - $69.99",
  "desc": "This query finds the 5 tracks with the highest prices in our database, ordering them from most to least expensive."
}

Database Schema:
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

export const getQuery = async (query: string, sys: string, uri: string) => {
  console.log("generating db meta....")
  const metaData = await generateTableMetaData(uri);
  const stringMetaData = JSON.stringify(metaData);

  console.log("Generating relevant metadata...")
  const relevantMetaData = await getRelevantMetaData(query, stringMetaData);
  console.log("Relevant Metadata Generated: ", relevantMetaData);

  // Update the queryPrompts template to be more explicit about data formatting
  const queryPrompts = `
  ### Task:
  Analyze the following database metadata and generate a comprehensive response including:
  1. An optimized PostgreSQL/MySql query
  2. Detailed reasoning about your approach
  3. Information about tables and columns used
  4. A natural language response formatting the results in a user-friendly way

  ### Important Notes About Results:
  - The natural_response must contain ACTUAL data from the query, not placeholders
  - Use proper formatting with real values (e.g., "1. Stairway to Heaven - $5.99")
  - Never use placeholders like [Track Name] or [Price]
  - If showing currency, use proper formatting (e.g., $19.99)
  - Include actual numbers and names in the results
  
  ### Rules:
  - Use only the provided metadata (tables, columns, relationships)
  - Return a complete JSON response with query and reasoning
  - Ensure queries are optimized and properly joined using foreign keys
  - Include step-by-step explanation of your thought process
  - Format the expected results in a natural language response
  - Make the output human-readable and easily understandable
  
  #### Database Metadata:
  ${relevantMetaData}
  
  #### User Query:
  "${query}"
  
  ### Expected Output Format:
  {
    "query": "Your SQL query here",
    "reasoning": {
      "steps": ["Step 1", "Step 2", ...],
      "optimization_notes": ["Note 1", "Note 2", ...]
    },
    "tables_used": ["table1", "table2"],
    "columns_used": ["table1.column1", "table2.column2"],
    "natural_response": "Actual results with queried real data, properly formatted. Example:\n1. Sweet Child O' Mine - $29.99\n2. November Rain - $24.99",
    "desc": "A brief explanation of what the query does and what data it returns"
  }
  `;

  const rawResponse = await callGemini(queryPrompts, system + stringMetaData);
  console.log("RawResponse: ", rawResponse)

  return sanitizeResponse(rawResponse!);
}

export const getRelevantMetaData = async (queryByUser: string, metaData: string) => {
  const relevantMetaDataQuery = `
  ### Task:
- Extract **only the necessary tables, columns, and relationships** required to answer the user's query.
- Do **not** include unrelated tables or columns.
- If no relevant data exists, return "{}" (empty JSON object).
- Ensure foreign key relations are included.


### Output Format:

 ### Output Format:
  {
    "metadata": {
      "tables": [
        {
          "name": "table_name",
          "columns": ["column1", "column2"],
          "relationships": [
            { "foreign_table": "other_table", "foreign_key": "column_name" }
          ]
        }
      ]
    },
    "reasoning": {
      "table_selection": ["Reason for selecting table 1", "Reason for selecting table 2"],
      "relationship_usage": ["How relationship 1 is relevant", "How relationship 2 is relevant"]
    }
  }


### Database Metadata:
${metaData}

### User Query:
"${queryByUser}"

`;


  const response = await callGemini(relevantMetaDataQuery, "");
  return response;
}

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
