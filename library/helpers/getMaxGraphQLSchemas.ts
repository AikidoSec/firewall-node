const MAX_GRAPHQL_SCHEMAS = 10;

export function getMaxGraphQLSchemas() {
  if (process.env.AIKIDO_MAX_GRAPHQL_SCHEMAS) {
    const parsed = parseInt(process.env.AIKIDO_MAX_GRAPHQL_SCHEMAS, 10);
    if (!isNaN(parsed) && parsed >= 0) {
      return parsed;
    }
  }

  return MAX_GRAPHQL_SCHEMAS;
}
