import { GoogleGenerativeAI } from "@google/generative-ai";
import { Sequelize } from 'sequelize';

interface QueryValidationResult {
  isValid: boolean;
  correctedQuery?: string;
  error?: string;
}

export async function validateAndCorrectQuery(
  query: string, 
  sequelize: Sequelize
): Promise<QueryValidationResult> {
  try {
    // First try to validate the query syntax using sequelize.query with type checking
    try {
      await sequelize.query(query, { type: 'SELECT', logging: false });
      return { isValid: true };
    } catch (error) {
      // If validation fails, use Gemini to correct the query
      if (!process.env.GEMINI_API_KEY) {
        throw new Error("GEMINI_API_KEY is not set");
      }

      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
      const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash-lite" });

      const prompt = `Fix this SQL query while maintaining its original objective and logic. 
        Important: Return ONLY a valid MariaDB SQL query in a single line.
        Pay special attention to:
        - Use DATE_FORMAT for date formatting
        - Proper CAST syntax
        - Correct function parameters
        - No line breaks in the query
        
        Original query: "${query}"
        Error: "${error instanceof Error ? error.message : 'Unknown error'}"`;

      const result = await model.generateContent(prompt);
      let correctedQuery = result.response.text().trim();
      
      // Enhanced cleanup of the response
      correctedQuery = correctedQuery
        // Remove markdown and code blocks
        .replace(/```sql\n?/g, '')
        .replace(/```\n?/g, '')
        // Remove all newlines and normalize spaces
        .replace(/\n/g, ' ')
        .replace(/\s+/g, ' ')
        // Clean up date functions
        .replace(/DATE_FORMAT\s*\(\s*/gi, 'DATE_FORMAT(')
        .replace(/CAST\s*\(\s*/gi, 'CAST(')
        // Handle function parameters
        .replace(/\s*,\s*/g, ', ')
        .replace(/\s*\)/g, ')')
        // Format SQL keywords
        .replace(/\s*(SELECT|FROM|WHERE|GROUP BY|ORDER BY|HAVING|JOIN|ON)\s+/gi, ' $1 ')
        .trim();

      // Additional validation for date functions
      if (correctedQuery.includes('DATE_FORMAT') && !correctedQuery.match(/DATE_FORMAT\([^,]+,[^)]+\)/)) {
        return {
          isValid: false,
          error: 'Invalid DATE_FORMAT syntax'
        };
      }

      // Additional validation checks
      if (!correctedQuery.toUpperCase().startsWith('SELECT')) {
        return {
          isValid: false,
          error: 'Invalid query structure: Must start with SELECT'
        };
      }

      // Check for balanced parentheses
      if ((correctedQuery.match(/\(/g) || []).length !== (correctedQuery.match(/\)/g) || []).length) {
        return {
          isValid: false,
          error: 'Invalid query structure: Unbalanced parentheses'
        };
      }

      // Validate the corrected query
      try {
        await sequelize.query(correctedQuery, { 
          type: 'SELECT',
          logging: false,
          raw: true 
        });
        return { 
          isValid: true, 
          correctedQuery: correctedQuery 
        };
      } catch (secondError) {
        return { 
          isValid: false, 
          error: `Failed to correct query: ${secondError instanceof Error ? secondError.message : 'Unknown error'}` 
        };
      }
    }
  } catch (error) {
    return { 
      isValid: false, 
      error: error instanceof Error ? error.message : 'Unknown error' 
    };
  }
}