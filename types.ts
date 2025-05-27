export interface Relationships {
  table_schema: string;
  table_name: string;
  column_name: string;
  foreign_table_name: string;
  foreign_column_name: string;
}

export interface DbColumns {
  column_name: string;
  data_type: string;
}

export interface DbTable {
  table_schema: string;
  table_name: string;
  columns?: DbColumns[];
}

export interface DbMetadata {
  tables: DbTable[];
  relationships: Relationships[];
}