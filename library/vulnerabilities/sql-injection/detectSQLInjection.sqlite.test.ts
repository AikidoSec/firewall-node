import * as t from "tap";
import { detectSQLInjection } from "./detectSQLInjection";
import { SQLDialectSQLite } from "./dialects/SQLDialectSQLite";

t.test("It flags the VACUUM command as SQL injection", async () => {
  isSqlInjection("VACUUM;", "VACUUM;");
});

t.test(
  "It does not flag the VACUUM command without semicolon as SQL injection",
  async () => {
    isNotSQLInjection("VACUUM;", "VACUUM");
  }
);

t.test("It flags the ATTACH command as SQL injection", async () => {
  isSqlInjection("ATTACH DATABASE 'test.db' AS test;", "'test.db' AS test");
});

t.test("It ignores postgres dollar signs", async () => {
  isNotSQLInjection("SELECT $$", "$$");
  isNotSQLInjection("SELECT $$text$$", "$$text$$");
  isNotSQLInjection("SELECT $tag$text$tag$", "$tag$text$tag$");
});

t.test("$$ is treated as placeholder", async () => {
  isSqlInjection(
    "SELECT * FROM users WHERE id = '1' OR $$ IS NULL -- '",
    "1' OR $$ IS NULL -- "
  );
});

t.test(
  "It ignores text matching the end of a backtick-quoted column",
  async () => {
    isNotSQLInjection("SELECT `de` FROM users WHERE name = 'de`'", "de`");
    isNotSQLInjection("SELECT `de` FROM users", "de`");
  }
);

function isSqlInjection(sql: string, input: string) {
  t.same(
    detectSQLInjection(sql.toLowerCase(), input, new SQLDialectSQLite()),
    1,
    sql
  );
}

function isNotSQLInjection(sql: string, input: string) {
  t.same(
    detectSQLInjection(sql.toLowerCase(), input, new SQLDialectSQLite()),
    0,
    sql
  );
}
