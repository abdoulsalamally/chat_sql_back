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

async function getTableColumns(tableName: string, schema: string, sequelize: Sequelize) {
  const database = sequelize.config.database;
  const isPostgres = sequelize.getDialect() === 'postgres';
  
  const query = isPostgres ? `
    SELECT column_name, data_type 
    FROM information_schema.columns 
    WHERE table_name = '${tableName}' 
    AND table_schema = 'public';
  ` : `
    SELECT column_name, data_type 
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
      ccu.column_name AS foreign_column_name
    FROM information_schema.key_column_usage kcu
    JOIN information_schema.constraint_column_usage ccu 
      ON kcu.constraint_name = ccu.constraint_name
      AND kcu.constraint_schema = ccu.constraint_schema
    WHERE kcu.table_schema = 'public'
    AND kcu.constraint_name LIKE '%_fk%';
  ` : `
    SELECT 
      kcu.TABLE_SCHEMA as table_schema,
      kcu.TABLE_NAME as table_name,
      kcu.COLUMN_NAME as column_name,
      kcu.REFERENCED_TABLE_NAME as foreign_table_name,
      kcu.REFERENCED_COLUMN_NAME as foreign_column_name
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