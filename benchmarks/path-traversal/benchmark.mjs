/**
 * Checks that a filename which can't match does not extract all strings from a large request.
 */
import { fileURLToPath } from "node:url";

const buildDir =
  process.env.AIKIDO_BUILD_DIR ||
  fileURLToPath(new URL("../../build", import.meta.url));
const { checkContextForPathTraversal } = await import(
  `${buildDir}/vulnerabilities/path-traversal/checkContextForPathTraversal.js`
);

const BODY_SIZE_MB = 20;
const RUNS = 5;
const MIN_SPEEDUP = 10;

function createBody() {
  const items = [];
  const approxBytesPerItem = 300;
  for (let i = 0; i < (BODY_SIZE_MB * 1024 * 1024) / approxBytesPerItem; i++) {
    items.push({
      id: i,
      name: `user-${i}`,
      bio: "x".repeat(200) + i,
      path: i % 50 === 0 ? `/some/dir/file${i}` : `plain${i}`,
    });
  }
  return { items };
}

const body = createBody();

function createContext() {
  return {
    cookies: {},
    headers: {},
    remoteAddress: "1.1.1.1",
    method: "POST",
    url: "/upload",
    query: {},
    body,
    routeParams: {},
    source: "express",
    route: undefined,
  };
}

function measure(filename) {
  const timings = [];
  let context;
  let result;

  for (let i = 0; i < RUNS; i++) {
    context = createContext();
    const start = performance.now();
    result = checkContextForPathTraversal({
      filename,
      operation: "fs.readFile",
      context,
    });
    timings.push(performance.now() - start);
  }

  timings.sort((a, b) => a - b);
  return { median: timings[Math.floor(RUNS / 2)], context, result };
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

measure("../warmup.txt");

const skipped = measure("app.js");
const scanned = measure("../app.js");

console.info(
  `Filename without path traversal: ${(skipped.median * 1000).toFixed(1)}µs, full scan: ${(scanned.median * 1000).toFixed(1)}µs`
);

if (skipped.result !== undefined || scanned.result !== undefined) {
  fail("Expected no path traversal to be detected");
}

if (skipped.context.cachePathTraversal !== undefined) {
  fail("User input was extracted even though the filename can't match");
}

if (!scanned.context.cachePathTraversal) {
  fail("Expected the full scan to extract user input, benchmark is invalid");
}

if (skipped.median * MIN_SPEEDUP > scanned.median) {
  fail(
    `Skipping the scan should be at least ${MIN_SPEEDUP}x faster than a full scan`
  );
}

console.info("Path traversal benchmark passed");
