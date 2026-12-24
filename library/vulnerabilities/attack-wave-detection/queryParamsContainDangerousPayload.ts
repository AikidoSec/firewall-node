import type { Context } from "../../agent/Context";
import { getDecodedURLPath } from "../../helpers/getDecodedURLPath";
import { extractStringsFromUserInput } from "../../helpers/extractStringsFromUserInput";

const keywords = [
  "SELECT (CASE WHEN",
  "SELECT COUNT(",
  "SLEEP(",
  "WAITFOR DELAY",
  "SELECT LIKE(CHAR(",
  "INFORMATION_SCHEMA.COLUMNS",
  "INFORMATION_SCHEMA.TABLES",
  "MD5(",
  "DBMS_PIPE.RECEIVE_MESSAGE",
  "SYSIBM.SYSTABLES",
  "RANDOMBLOB(",
  "SELECT * FROM",
  "1'='1",
  "PG_SLEEP(",
  "UNION ALL SELECT",
  "../",
];

function findDangerousKeyword(str: string): string | undefined {
  // Performance optimization
  // Some keywords like ../ are shorter than this min length check
  // However, they are part of a larger string in the most cases
  // e.g. ../etc/passwd or MD5(something)
  if (str.length < 5 || str.length > 1_000) {
    return undefined;
  }

  const upperStr = str.toUpperCase();
  for (const keyword of keywords) {
    if (upperStr.includes(keyword)) {
      return keyword;
    }
  }
  return undefined;
}

export function getDangerousPathKeyword(context: Context): string | undefined {
  if (!context.url) {
    return undefined;
  }
  return findDangerousKeyword(getDecodedURLPath(context.url));
}

export function getDangerousQueryKeywords(context: Context): string[] {
  if (!context.query) {
    return [];
  }

  const queryStrings = extractStringsFromUserInput(context.query);
  if (!queryStrings) {
    return [];
  }

  const found = new Set<string>();
  for (const str of queryStrings) {
    const keyword = findDangerousKeyword(str);
    if (keyword) {
      found.add(keyword);
    }
  }
  return Array.from(found);
}
