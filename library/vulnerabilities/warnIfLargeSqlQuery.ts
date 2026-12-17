import { colorText } from "../helpers/colorText";
import { warnBox } from "../helpers/warnBox";

const LARGE_SQL_QUERY_LENGTH = 100_000;

let warnedAboutLargeSqlQuery = false;

export function warnIfLargeSqlQuery(sql: string): void {
  const length = sql.length;
  if (warnedAboutLargeSqlQuery || length <= LARGE_SQL_QUERY_LENGTH) {
    return;
  }

  warnedAboutLargeSqlQuery = true;
  try {
    // oxlint-disable-next-line no-console
    console.warn(
      colorText(
        "red",
        warnBox(
          `Zen is analyzing a large SQL query (${length} characters). Use placeholders instead of formatting values into the SQL string. For example, with mysql2: pool.query("SELECT * FROM orders WHERE id = ?", [id])`
        )
      )
    );
  } catch {
    // A broken logger must not interrupt SQL analysis.
  }
}
