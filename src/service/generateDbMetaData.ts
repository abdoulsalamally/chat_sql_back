// const tables = [];

import { Sequelize } from "sequelize";
import { DbColumns, DbMetadata, DbTable, Relationships } from "../../types";


// for(const table of tables){
//   const colsAndDataTypes = [];
//   updateTables();
// }

// const relationShips = [];

export const getTablesAndSchemas = async (sequelize: Sequelize) => {
  const database = sequelize.config.database;
  const isPostgres = sequelize.getDialect() === 'postgres';
  
  const query = isPostgres ? `
    SELECT table_schema, table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public'
    AND table_type = 'BASE TABLE';
  ` : `
    SELECT table_schema, table_name 
    FROM information_schema.tables 
    WHERE table_schema = '${database}'
    AND table_type = 'BASE TABLE';
  `;

  const result = await sequelize.query(query) as [DbTable[], unknown];
  const tables = result[0];
  if(tables.length > 0){
    for(const tab of tables){
      const cols = await getTableColumns(tab.table_name, database, sequelize);
      tab.columns = cols;
    }
  }

  return tables;
}

// Add type mapping between different SQL dialects
const dialectDataTypeMap = {
  postgres: {
    'numeric': 'DECIMAL(65,2)',
    'decimal': 'DECIMAL(65,2)',
    'double precision': 'DOUBLE',
    'real': 'FLOAT',
    'timestamp without time zone': 'DATETIME',
    'timestamp': 'DATETIME',
    'date': 'DATE',
    'time': 'TIME',
    'character varying': 'VARCHAR',
    'bool': 'BOOLEAN',
    'integer': 'INT',
    'bigint': 'BIGINT',
    'text': 'TEXT',
    'json': 'JSON',
    'jsonb': 'JSON'
  },
  mysql: {
    'decimal': 'DECIMAL(65,2)',
    'numeric': 'DECIMAL(65,2)',
    'double': 'DOUBLE',
    'float': 'FLOAT',
    'datetime': 'DATETIME',
    'timestamp': 'TIMESTAMP',
    'date': 'DATE',
    'time': 'TIME',
    'varchar': 'VARCHAR',
    'char': 'CHAR',
    'tinyint(1)': 'BOOLEAN',
    'int': 'INT',
    'bigint': 'BIGINT',
    'text': 'TEXT',
    'json': 'JSON'
  }
};

async function getTableColumns(tableName: string, schema: string, sequelize: Sequelize) {
  const database = sequelize.config.database;
  const dialect = sequelize.getDialect();
  const isPostgres = dialect === 'postgres';
  
  const query = isPostgres ? `
    SELECT 
      column_name,
      CASE 
        WHEN data_type IN ('numeric', 'decimal') THEN 'DECIMAL(65,2)'
        WHEN data_type = 'double precision' THEN 'DOUBLE'
        WHEN data_type = 'real' THEN 'FLOAT'
        WHEN data_type = 'timestamp without time zone' THEN 'DATETIME'
        WHEN data_type = 'timestamp' THEN 'DATETIME'
        WHEN data_type = 'date' THEN 'DATE'
        WHEN data_type = 'time' THEN 'TIME'
        WHEN data_type = 'character varying' THEN 'VARCHAR'
        WHEN data_type = 'bool' THEN 'BOOLEAN'
        WHEN data_type = 'integer' THEN 'INT'
        WHEN data_type = 'bigint' THEN 'BIGINT'
        WHEN data_type = 'text' THEN 'TEXT'
        WHEN data_type IN ('json', 'jsonb') THEN 'JSON'
        ELSE UPPER(data_type)
      END as data_type,
      column_default,
      is_nullable,
      character_maximum_length,
      numeric_precision,
      numeric_scale
    FROM information_schema.columns 
    WHERE table_name = '${tableName}' 
    AND table_schema = 'public';
  ` : `
    SELECT 
      column_name,
      CASE 
        WHEN data_type IN ('decimal', 'numeric') THEN 'DECIMAL(65,2)'
        WHEN data_type = 'double' THEN 'DOUBLE'
        WHEN data_type = 'float' THEN 'FLOAT'
        WHEN data_type IN ('datetime', 'timestamp') THEN 'DATETIME'
        WHEN data_type = 'date' THEN 'DATE'
        WHEN data_type = 'time' THEN 'TIME'
        WHEN data_type = 'varchar' THEN 'VARCHAR'
        WHEN data_type = 'char' THEN 'CHAR'
        WHEN data_type = 'tinyint' AND CHARACTER_MAXIMUM_LENGTH = 1 THEN 'BOOLEAN'
        WHEN data_type = 'int' THEN 'INT'
        WHEN data_type = 'bigint' THEN 'BIGINT'
        WHEN data_type = 'text' THEN 'TEXT'
        WHEN data_type = 'json' THEN 'JSON'
        ELSE UPPER(data_type)
      END as data_type,
      column_default,
      is_nullable,
      character_maximum_length,
      numeric_precision,
      numeric_scale
    FROM information_schema.columns 
    WHERE table_name = '${tableName}' 
    AND table_schema = '${database}';
  `;

  const result = await sequelize.query(query);
  const columns = result[0];
  return columns as DbColumns[];
}

async function getTableRelationships(sequelize: Sequelize) {
  const database = sequelize.config.database;
  const isPostgres = sequelize.getDialect() === 'postgres';
  
  const query = isPostgres ? `
    SELECT 
      kcu.table_schema,
      kcu.table_name,
      kcu.column_name,
      ccu.table_name AS foreign_table_name,
      ccu.column_name AS foreign_column_name,
      tc.constraint_type
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu 
      ON tc.constraint_name = kcu.constraint_name
    JOIN information_schema.constraint_column_usage ccu 
      ON ccu.constraint_name = tc.constraint_name
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND kcu.table_schema = 'public';
  ` : `
    SELECT 
      kcu.TABLE_SCHEMA as table_schema,
      kcu.TABLE_NAME as table_name,
      kcu.COLUMN_NAME as column_name,
      kcu.REFERENCED_TABLE_NAME as foreign_table_name,
      kcu.REFERENCED_COLUMN_NAME as foreign_column_name,
      'FOREIGN KEY' as constraint_type
    FROM information_schema.KEY_COLUMN_USAGE kcu
    WHERE kcu.REFERENCED_TABLE_NAME IS NOT NULL
      AND kcu.TABLE_SCHEMA = '${database}';
  `;

  const results = await sequelize.query(query);
  return results[0] as Relationships[];
}

export const generateTableMetaData = async (uri: string | { [key: string]: any }) => {
  console.log("generating meta data...");
  
  let sequelize;
  if (typeof uri === 'string') {
    sequelize = new Sequelize(uri, { logging: false });
  } else {
    sequelize = new Sequelize({
      dialect: uri.dialect || 'mysql',
      host: uri.host,
      port: uri.port || 3306,
      username: uri.username,
      password: uri.password || '',
      database: uri.database,
      logging: false
    });
  }

  try {
    await sequelize.authenticate();
    const tables = await getTablesAndSchemas(sequelize);
    const relationships = await getTableRelationships(sequelize);
    const dbMetaData = { tables, relationships } as DbMetadata;
    
    await sequelize.close();
    return dbMetaData;
  } catch (error) {
    await sequelize.close();
    throw error;
  }
}