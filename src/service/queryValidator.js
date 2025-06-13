const { Sequelize } = require('sequelize');

const pgToMySqlFunctionMap = {
  'TO_CHAR': 'DATE_FORMAT',
  'DATE_TRUNC': 'DATE_FORMAT',
  'ROW_NUMBER': 'ROW_NUMBER',
  'OVER': 'OVER',
  'PARTITION BY': 'PARTITION BY',
  // Add more function mappings as needed
};

function transformQuery(query, dialect) {
  if (dialect === 'mysql') {
    let transformedQuery = query;

    // Convert EXTRACT to YEAR/MONTH/DAY functions
    transformedQuery = transformedQuery.replace(
      /EXTRACT\s*\(\s*YEAR\s+FROM\s+([^)]+)\)/gi,
      'YEAR($1)'
    );
    
    // Convert PostgreSQL CAST to MySQL CAST
    transformedQuery = transformedQuery.replace(
      /CAST\s*\(\s*([^)]+)\s+AS\s+NUMERIC\s*\)/gi,
      'CAST($1 AS DECIMAL(65,2))'
    );
    
    // Convert CURRENT_DATE without parentheses to CURDATE()
    transformedQuery = transformedQuery.replace(
      /CURRENT_DATE(?!\()/g,
      'CURDATE()'
    );

    // Handle interval mappings
    const intervalUnitMap = {
      'months': 'MONTH',
      'days': 'DAY',
      'hours': 'HOUR',
      'minutes': 'MINUTE',
      'seconds': 'SECOND',
      'weeks': 'WEEK',
      'years': 'YEAR',
      'month': 'MONTH',
      'day': 'DAY',
      'hour': 'HOUR',
      'minute': 'MINUTE',
      'second': 'SECOND',
      'week': 'WEEK',
      'year': 'YEAR'
    };

    // Convert PostgreSQL intervals
    transformedQuery = transformedQuery.replace(
      /INTERVAL\s*'(\d+)\s+(\w+)'/gi,
      (match, value, unit) => {
        const mysqlUnit = intervalUnitMap[unit.toLowerCase()] || unit.toUpperCase();
        return `INTERVAL ${value} ${mysqlUnit}`;
      }
    );

    // ...existing interval conversion code...

    // Convert SQLite strftime to MySQL DATE_FORMAT
    transformedQuery = transformedQuery.replace(
      /strftime\s*\(\s*'([^']+)'\s*,\s*([^,)]+)(?:\s*,\s*'([^']+)')?\s*\)/gi,
      (match, format, column, param) => {
        const mysqlFormat = format
          .replace('%Y', '%Y')
          .replace('%m', '%m')
          .replace('%d', '%d');
        
        if (param === 'now') {
          return `DATE_FORMAT(NOW(), '${mysqlFormat}')`;
        }
        return `DATE_FORMAT(${column}, '${mysqlFormat}')`;
      }
    );

    // Replace TO_CHAR with DATE_FORMAT
    transformedQuery = transformedQuery.replace(
      /TO_CHAR\s*\(\s*([^,)]+)(?:\s*,\s*'([^']+)')?\s*\)/gi,
      (match, column, format) => {
        if (!format) return column;
        const mysqlFormat = format
          .replace('YYYY', '%Y')
          .replace('MM', '%m')
          .replace('DD', '%d');
        return `DATE_FORMAT(${column}, '${mysqlFormat}')`;
      }
    );

    // Replace DATE_TRUNC with more flexible pattern
    transformedQuery = transformedQuery.replace(
      /DATE_TRUNC\s*\(\s*'([^']+)'\s*,\s*([^)]+)\s*\)/gi,
      (match, unit, column) => {
        switch (unit.toLowerCase()) {
          case 'month':
            return `DATE_FORMAT(${column}, '%Y-%m-01')`;
          case 'year':
            return `DATE_FORMAT(${column}, '%Y-01-01')`;
          case 'day':
            return `DATE_FORMAT(${column}, '%Y-%m-%d')`;
          default:
            return column;
        }
      }
    );

    // Fix window functions syntax if needed
    transformedQuery = transformedQuery.replace(
      /ROW_NUMBER\s*\(\s*\)\s*OVER\s*\((PARTITION BY[^)]+)\)/gi,
      'ROW_NUMBER() OVER ($1)'
    );

    console.log('Transformed query:', transformedQuery);
    return transformedQuery;
  }
  return query;
}

async function validateAndCorrectQuery(query, sequelize) {
  // Trim whitespace and normalize query
  const normalizedQuery = query.trim().replace(/\s+/g, ' ');
  
  // Log the query for debugging
  console.log('Original query:', normalizedQuery);

  // Basic validation checks
  if (!normalizedQuery) {
    return {
      isValid: false,
      error: 'Query cannot be empty'
    };
  }

  // Check if query starts with SELECT or WITH (case insensitive)
  const upperQuery = normalizedQuery.toUpperCase();
  if (!upperQuery.startsWith('SELECT') && !upperQuery.startsWith('WITH')) {
    return {
      isValid: false,
      error: 'Invalid query structure: Must start with SELECT or WITH'
    };
  }

  try {
    // Transform query based on dialect
    const transformedQuery = transformQuery(normalizedQuery, sequelize.getDialect());
    console.log('Transformed query:', transformedQuery);

    // Validate query using sequelize.query with type checking
    await sequelize.query(transformedQuery, { type: 'SELECT' });
    
    return {
      isValid: true,
      correctedQuery: transformedQuery
    };
  } catch (error) {
    return {
      isValid: false,
      error: error instanceof Error ? error.message : 'Invalid query structure'
    };
  }
}

module.exports = {
  validateAndCorrectQuery,
  transformQuery
};