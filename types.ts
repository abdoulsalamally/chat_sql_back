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
  column_default?: string | null;
  is_nullable: string;
  character_maximum_length?: number | null;
  numeric_precision?: number | null;
  numeric_scale?: number | null;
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