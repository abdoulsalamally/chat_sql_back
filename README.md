# ChatSQL — Backend

The Express API and data-access layer for ChatSQL, a natural-language interface for querying relational databases. The backend inspects database metadata, uses Gemini to generate SQL and natural-language explanations, validates generated queries, executes accepted read queries, and exposes the results to the frontend.

The React frontend is maintained separately in [chat_sql_ui](https://github.com/abdoulsalamally/chat_sql_ui).

## Features

- Express API for natural-language database queries
- Database metadata discovery, including tables, columns, data types, and foreign-key relationships
- Gemini-powered SQL generation and relevant-schema selection
- SQL validation and execution through Sequelize
- MySQL and PostgreSQL connection paths in the main API configuration
- English and French prompt/response handling
- AI-generated sample questions based on database metadata
- Natural-language summaries of query results
- Text-to-speech audio generation through Amazon Polly
- Database table listing and connection-test endpoints

## Technology

- Node.js and Express
- Google Generative AI SDK (Gemini 2.0 Flash Lite)
- Sequelize
- MySQL2 and PostgreSQL client libraries
- Amazon Polly SDK
- dotenv and Morgan

## Request flow

1. The frontend sends a natural-language question and language to POST /api/getResult.
2. The backend connects to the database configured on the server and reads schema metadata.
3. Gemini selects relevant metadata and proposes a SQL query with a structured explanation.
4. The backend applies its query validation and dialect-specific transformation logic.
5. A query accepted by the validator is executed against the configured database.
6. Gemini generates a natural-language summary of the returned rows.
7. The API returns the result rows and supporting query information to the frontend.

## Getting started

### Prerequisites

- Node.js and npm
- A MySQL or PostgreSQL database accessible from the backend host
- A Google Gemini API key
- AWS credentials with permission to use Amazon Polly if text-to-speech is required

### 1. Clone and install

~~~bash
git clone https://github.com/abdoulsalamally/chat_sql_back.git
cd chat_sql_back
npm install
~~~

### 2. Configure environment variables

Create a .env file in the backend root directory. The current database configuration in db.js reads the following variables:

~~~env
PORT=3000

# Gemini
GEMINI_API_KEY=

# Active database type in db.js: mysql or postgresql
# The checked-in configuration currently selects mysql.
DB_HOST=localhost
DB_PORT=3306
DB_USERNAME=
DB_PASSWORD=
DB_DATABASE=

# Used when db.js is configured to use PostgreSQL
POSTGRES_URI=

# Amazon Polly (required for text-to-speech in the current implementation)
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
~~~

Never commit your real .env file or paste credentials into source code. Use a database account with only the permissions required by the application.

**Database selection:** The current db.js sets the active database type in source code. Set it to mysql or postgresql as appropriate. For MySQL, configure DB_HOST, DB_PORT, DB_USERNAME, DB_PASSWORD, and DB_DATABASE. For PostgreSQL, configure POSTGRES_URI.

### 3. Start the backend

Development mode:

~~~bash
npm run dev
~~~

Standard start:

~~~bash
npm start
~~~

The API uses the PORT environment variable. If it is not set, configure it before starting the server.

### 4. Connect the frontend

In the [frontend repository](https://github.com/abdoulsalamally/chat_sql_ui), set API_ROUTE in config.tsx to the backend URL, for example:

~~~ts
export const API_ROUTE = 'http://localhost:3000/'
~~~

## API endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | / | Backend welcome response |
| GET | /api/getTables | List tables in the configured database |
| GET | /api/testConnection | Test the configured database connection |
| POST | /api/getResult | Generate, validate, and execute a natural-language database query |
| POST | /api/getSuggestions | Generate suggested questions from database metadata |
| POST | /api/text-to-speech | Convert supplied text to MP3 audio using Amazon Polly |

### Example request: generate a query

~~~http
POST /api/getResult
Content-Type: application/json
~~~

~~~json
{
  "query": "Show the five customers with the highest number of orders",
  "language": "en"
}
~~~

The response includes returned rows and an info object containing generated SQL, reasoning/optimization notes, referenced tables and columns, a description, and a natural-language response.

## Important implementation notes

- The main /api/getResult endpoint uses the database connection configured by the backend. It does not receive database credentials from the frontend request.
- The current SQL-generation path uses Gemini 2.0 Flash Lite. An Anthropic service module is present in the repository, but the inspected main query-generation flow does not call it.
- The SQL validator checks that generated statements begin with SELECT or WITH, applies selected MySQL syntax transformations, and attempts execution as a SELECT query. This should not be treated as a complete SQL security boundary.
- The project contains database configuration and connection details that have historically been committed in source files. Rotate any exposed database passwords/connection credentials before deployment and move all secrets into environment variables.
- Restrict network access to the API and database appropriately before exposing the service publicly. The current Express CORS configuration allows all origins.

## Related repository

- [ChatSQL Frontend](https://github.com/abdoulsalamally/chat_sql_ui)

## License

This project is licensed under the MIT License. See the LICENSE file.
