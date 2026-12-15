import * as t from "tap";
import { getMaxGraphQLSchemas } from "./getMaxGraphQLSchemas";

t.test("it works", async (t) => {
  delete process.env.AIKIDO_MAX_GRAPHQL_SCHEMAS;
  t.same(getMaxGraphQLSchemas(), 10);
  process.env.AIKIDO_MAX_GRAPHQL_SCHEMAS = "5";
  t.same(getMaxGraphQLSchemas(), 5);
  process.env.AIKIDO_MAX_GRAPHQL_SCHEMAS = "0";
  t.same(getMaxGraphQLSchemas(), 0);
  process.env.AIKIDO_MAX_GRAPHQL_SCHEMAS = "abc";
  t.same(getMaxGraphQLSchemas(), 10);
  process.env.AIKIDO_MAX_GRAPHQL_SCHEMAS = "-1";
  t.same(getMaxGraphQLSchemas(), 10);
  delete process.env.AIKIDO_MAX_GRAPHQL_SCHEMAS;
});
