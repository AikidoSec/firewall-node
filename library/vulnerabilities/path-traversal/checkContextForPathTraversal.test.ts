import * as t from "tap";
import { checkContextForPathTraversal } from "./checkContextForPathTraversal";
import { captureStack } from "../../helpers/captureStack";
import type { Context } from "../../agent/Context";

const unsafeContext = {
  filename: "../file/test.txt",
  operation: "operation",
  context: {
    cookies: {},
    headers: {},
    remoteAddress: "ip",
    method: "POST",
    url: "url",
    query: {},
    body: {},
    routeParams: {
      path: "../file",
    },
    source: "express",
    route: undefined,
  },
};

t.test(
  "it detects path traversal when attacker uses backslashes (POSIX bypass)",
  async () => {
    t.same(
      checkContextForPathTraversal({
        filename: "../../../../etc/hosts",
        operation: "path.resolve",
        context: {
          cookies: {},
          headers: {},
          remoteAddress: "ip",
          method: "GET",
          url: "url",
          query: {
            file: "..\\..\\..\\..\\etc\\hosts",
          },
          body: {},
          routeParams: {},
          source: "express",
          route: undefined,
        },
      }),
      {
        operation: "path.resolve",
        kind: "path_traversal",
        source: "query",
        pathsToPayload: [".file"],
        metadata: {
          filename: "../../../../etc/hosts",
        },
        payload: "..\\..\\..\\..\\etc\\hosts",
      }
    );
  }
);

t.test("it detects path traversal from route parameter", async () => {
  t.same(checkContextForPathTraversal(unsafeContext), {
    operation: "operation",
    kind: "path_traversal",
    source: "routeParams",
    pathsToPayload: [".path"],
    metadata: {
      filename: "../file/test.txt",
    },
    payload: "../file",
  });
});

t.test("it does not flag safe operation", async () => {
  t.same(
    checkContextForPathTraversal({
      filename: "../../web/spec-extension/cookies",
      operation: "path.normalize",
      context: {
        url: "/_next/static/RjAvHy_jB1ciRT_xBrSyI/_ssgManifest.js",
        method: "GET",
        headers: {
          host: "localhost:3000",
          connection: "keep-alive",
          pragma: "no-cache",
          "cache-control": "no-cache",
          "sec-ch-ua":
            '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
          "sec-ch-ua-mobile": "?0",
          "user-agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          "sec-ch-ua-platform": '"macOS"',
          accept: "*/*",
          "sec-fetch-site": "same-origin",
          "sec-fetch-mode": "no-cors",
          "sec-fetch-dest": "script",
          referer: "http://localhost:3000/",
          "accept-encoding": "gzip, deflate, br, zstd",
          "accept-language": "nl,en;q=0.9,en-US;q=0.8",
          cookie: "Phpstorm-8262f4a6=6a1925f9-2f0e-45ea-8336-a6988d56b1aa",
          "x-forwarded-host": "localhost:3000",
          "x-forwarded-port": "3000",
          "x-forwarded-proto": "http",
          "x-forwarded-for": "127.0.0.1",
        },
        route: undefined,
        query: {},
        source: "http.createServer",
        routeParams: {},
        cookies: {
          "Phpstorm-8262f4a6": "6a1925f9-2f0e-45ea-8336-a6988d56b1aa",
        },
        body: undefined,
        remoteAddress: "127.0.0.1",
      },
    }),
    undefined
  );
});

t.test("it detects path traversal with URL", async () => {
  t.same(
    checkContextForPathTraversal({
      ...unsafeContext,
      filename: new URL("file:///../file/test.txt"),
    }),
    {
      operation: "operation",
      kind: "path_traversal",
      source: "routeParams",
      pathsToPayload: [".path"],
      metadata: {
        filename: "/file/test.txt",
      },
      payload: "../file",
    }
  );
});

t.test("it detects path traversal with Buffer", async () => {
  t.same(
    checkContextForPathTraversal({
      ...unsafeContext,
      filename: Buffer.from("../file/test.txt"),
    }),
    {
      operation: "operation",
      kind: "path_traversal",
      source: "routeParams",
      pathsToPayload: [".path"],
      metadata: {
        filename: "../file/test.txt",
      },
      payload: "../file",
    }
  );
});

t.test("it ignores non utf-8 Buffer", async () => {
  t.same(
    checkContextForPathTraversal({
      ...unsafeContext,
      filename: Buffer.from([0x80, 0x81, 0x82, 0x83]),
    }),
    undefined
  );
});

t.test("it ignores invalid filename type", async () => {
  t.same(
    checkContextForPathTraversal({
      ...unsafeContext,
      // @ts-expect-error Testing invalid type
      filename: new Date(),
    }),
    undefined
  );
});

t.test("it works with control characters removed by new URL", async (t) => {
  const queries = [".\t./etc/passwd", ".\n./etc/passwd", ".\r./etc/passwd"];

  for (const query of queries) {
    t.same(
      checkContextForPathTraversal({
        filename: new URL(`file:///test/${query}`),
        operation: "operation",
        context: {
          cookies: {},
          headers: {},
          remoteAddress: "ip",
          method: "POST",
          url: "url",
          query: {
            q: query,
          },
          body: {},
          routeParams: {},
          source: "express",
          route: undefined,
        },
      }),
      {
        operation: "operation",
        kind: "path_traversal",
        source: "query",
        pathsToPayload: [".q"],
        metadata: {
          filename: "/etc/passwd",
        },
        payload: query,
      }
    );
  }
});

t.test("it detects path traversal with non lowercase URL scheme", async () => {
  t.same(
    checkContextForPathTraversal({
      filename: new URL("filE:///../file/test.txt"),
      operation: "operation",
      context: {
        cookies: {},
        headers: {},
        remoteAddress: "ip",
        method: "POST",
        url: "url",
        query: {
          file: "filE:///../file/test.txt",
        },
        body: {},
        routeParams: {},
        source: "express",
        route: undefined,
      },
    }),
    {
      operation: "operation",
      kind: "path_traversal",
      source: "query",
      pathsToPayload: [".file"],
      metadata: {
        filename: "/file/test.txt",
      },
      payload: "filE:///../file/test.txt",
    }
  );

  t.same(
    checkContextForPathTraversal({
      filename: new URL("filE:///test/../file/test.txt"),
      operation: "operation",
      context: {
        cookies: {},
        headers: {},
        remoteAddress: "ip",
        method: "POST",
        url: "url",
        query: {
          file: "filE:///test/../file/test.txt",
        },
        body: {},
        routeParams: {},
        source: "express",
        route: undefined,
      },
    }),
    {
      operation: "operation",
      kind: "path_traversal",
      source: "query",
      pathsToPayload: [".file"],
      metadata: {
        filename: "/file/test.txt",
      },
      payload: "filE:///test/../file/test.txt",
    }
  );

  t.same(
    checkContextForPathTraversal({
      filename: new URL("filE:///test/../file/test.txt"),
      operation: "operation",
      context: {
        cookies: {},
        headers: {},
        remoteAddress: "ip",
        method: "POST",
        url: "url",
        query: {
          file: "filE:///test/../file/test.txt",
        },
        body: {},
        routeParams: {},
        source: "express",
        route: undefined,
      },
    }),
    {
      operation: "operation",
      kind: "path_traversal",
      source: "query",
      pathsToPayload: [".file"],
      metadata: {
        filename: "/file/test.txt",
      },
      payload: "filE:///test/../file/test.txt",
    }
  );
  t.same(
    checkContextForPathTraversal({
      filename: new URL("filE:///test/../file/Test.txt"),
      operation: "operation",
      context: {
        cookies: {},
        headers: {},
        remoteAddress: "ip",
        method: "POST",
        url: "url",
        query: {
          file: "filE:///test/../file/Test.txt",
        },
        body: {},
        routeParams: {},
        source: "express",
        route: undefined,
      },
    }),
    {
      operation: "operation",
      kind: "path_traversal",
      source: "query",
      pathsToPayload: [".file"],
      metadata: {
        filename: "/file/Test.txt",
      },
      payload: "filE:///test/../file/Test.txt",
    }
  );
});

t.test(
  "it detects path traversal with URL with non printable characters",
  async () => {
    t.same(
      checkContextForPathTraversal({
        filename: new URL("\u0014file:///test/../file/test.txt"),
        operation: "operation",
        context: {
          cookies: {},
          headers: {},
          remoteAddress: "ip",
          method: "POST",
          url: "url",
          query: {
            file: "\u0014file:///test/../file/test.txt",
          },
          body: {},
          routeParams: {},
          source: "express",
          route: undefined,
        },
      }),
      {
        operation: "operation",
        kind: "path_traversal",
        source: "query",
        pathsToPayload: [".file"],
        metadata: {
          filename: "/file/test.txt",
        },
        payload: "\u0014file:///test/../file/test.txt",
      }
    );

    t.same(
      checkContextForPathTraversal({
        filename: new URL("\u0015\u0015file:///test/../file/test.txt"),
        operation: "operation",
        context: {
          cookies: {},
          headers: {},
          remoteAddress: "ip",
          method: "POST",
          url: "url",
          query: {
            file: "\u0015\u0015file:///test/../file/test.txt",
          },
          body: {},
          routeParams: {},
          source: "express",
          route: undefined,
        },
      }),
      {
        operation: "operation",
        kind: "path_traversal",
        source: "query",
        pathsToPayload: [".file"],
        metadata: {
          filename: "/file/test.txt",
        },
        payload: "\u0015\u0015file:///test/../file/test.txt",
      }
    );

    t.same(
      checkContextForPathTraversal({
        filename: new URL("\0file:///test/../file/test.txt"),
        operation: "operation",
        context: {
          cookies: {},
          headers: {},
          remoteAddress: "ip",
          method: "POST",
          url: "url",
          query: {
            file: "\0file:///test/../file/test.txt",
          },
          body: {},
          routeParams: {},
          source: "express",
          route: undefined,
        },
      }),
      {
        operation: "operation",
        kind: "path_traversal",
        source: "query",
        pathsToPayload: [".file"],
        metadata: {
          filename: "/file/test.txt",
        },
        payload: "\0file:///test/../file/test.txt",
      }
    );

    t.same(
      checkContextForPathTraversal({
        filename: new URL(" file:///test/../file/test.txt"),
        operation: "operation",
        context: {
          cookies: {},
          headers: {},
          remoteAddress: "ip",
          method: "POST",
          url: "url",
          query: {
            file: " file:///test/../file/test.txt",
          },
          body: {},
          routeParams: {},
          source: "express",
          route: undefined,
        },
      }),
      {
        operation: "operation",
        kind: "path_traversal",
        source: "query",
        pathsToPayload: [".file"],
        metadata: {
          filename: "/file/test.txt",
        },
        payload: " file:///test/../file/test.txt",
      }
    );

    t.same(
      checkContextForPathTraversal({
        filename: new URL("\tfile:///test/../file/test.txt"),
        operation: "operation",
        context: {
          cookies: {},
          headers: {},
          remoteAddress: "ip",
          method: "POST",
          url: "url",
          query: {
            file: "\tfile:///test/../file/test.txt",
          },
          body: {},
          routeParams: {},
          source: "express",
          route: undefined,
        },
      }),
      {
        operation: "operation",
        kind: "path_traversal",
        source: "query",
        pathsToPayload: [".file"],
        metadata: {
          filename: "/file/test.txt",
        },
        payload: "\tfile:///test/../file/test.txt",
      }
    );
  }
);

t.test(
  "it detects path traversal using percent-encoded dot segments",
  async (t) => {
    const payloads = ["%2e%2e", ".%2e", "%2e.", "%2E%2E"];

    for (const dotSegment of payloads) {
      const payload = `${dotSegment}/etc/passwd`;
      t.same(
        checkContextForPathTraversal({
          filename: new URL(payload, "file:///var/www/uploads/"),
          operation: "operation",
          context: {
            cookies: {},
            headers: {},
            remoteAddress: "ip",
            method: "POST",
            url: "url",
            query: {
              file: payload,
            },
            body: {},
            routeParams: {},
            source: "express",
            route: undefined,
          },
        }),
        {
          operation: "operation",
          kind: "path_traversal",
          source: "query",
          pathsToPayload: [".file"],
          metadata: {
            filename: "/var/www/etc/passwd",
          },
          payload: payload,
        },
        `payload: ${payload}`
      );
    }
  }
);

t.test(
  "it does not flag a segment that only looks like a dot segment",
  async () => {
    t.same(
      checkContextForPathTraversal({
        filename: new URL(
          "%2e%2e-backup/etc/passwd",
          "file:///var/www/uploads/"
        ),
        operation: "operation",
        context: {
          cookies: {},
          headers: {},
          remoteAddress: "ip",
          method: "POST",
          url: "url",
          query: {
            file: "%2e%2e-backup/etc/passwd",
          },
          body: {},
          routeParams: {},
          source: "express",
          route: undefined,
        },
      }),
      undefined
    );
  }
);

t.test("it skips the check while a stack trace is captured", async () => {
  const original = Error.prepareStackTrace;
  const results: unknown[] = [];
  Error.prepareStackTrace = (err, callSites) => {
    results.push(checkContextForPathTraversal(unsafeContext));
    return original ? original(err, callSites) : String(err);
  };

  try {
    captureStack();
  } finally {
    Error.prepareStackTrace = original;
  }

  t.same(results, [undefined]);
  t.match(checkContextForPathTraversal(unsafeContext), {
    kind: "path_traversal",
  });
});

t.test(
  "it skips extracting user input when the filename cannot match",
  async () => {
    const context: Context = {
      ...unsafeContext.context,
      cachePathTraversal: undefined,
      query: { file: "../file" },
    };

    t.same(
      checkContextForPathTraversal({
        filename: "app.js",
        operation: "operation",
        context,
      }),
      undefined
    );
    t.same(context.cachePathTraversal, undefined);

    t.match(
      checkContextForPathTraversal({
        filename: "../file/test.txt",
        operation: "operation",
        context,
      }),
      { kind: "path_traversal", source: "query" }
    );
    t.ok(context.cachePathTraversal);
  }
);

t.test("it still inspects absolute filenames and URL objects", async () => {
  t.match(
    checkContextForPathTraversal({
      filename: "/etc/passwd",
      operation: "operation",
      context: {
        ...unsafeContext.context,
        cachePathTraversal: undefined,
        query: { file: "/etc/passwd" },
      },
    }),
    { kind: "path_traversal", source: "query" }
  );

  t.match(
    checkContextForPathTraversal({
      filename: new URL("file:///../../etc/passwd"),
      operation: "operation",
      context: {
        ...unsafeContext.context,
        cachePathTraversal: undefined,
        query: { file: "../../etc/passwd" },
      },
    }),
    { kind: "path_traversal", source: "query" }
  );
});

const filenameCases: {
  filename: string;
  input: string;
  checkPathStart?: boolean;
  detected: boolean;
}[] = [
  { filename: "./../test.txt", input: "./../", detected: true },
  { filename: "/./etc/passwd", input: "/./etc/passwd", detected: true },
  {
    filename: "/./././root/test.txt",
    input: "/./././root",
    detected: true,
  },
  { filename: "/ETC/passwd", input: "/etc/passwd", detected: true },
  {
    filename: "/Applications/Zen.app",
    input: "/Applications/Zen.app",
    detected: true,
  },
  {
    filename: "/Users/user/test.txt",
    input: "/Users/user/",
    detected: true,
  },
  {
    filename: "../file/test.txt",
    input: "../file",
    checkPathStart: false,
    detected: true,
  },
  {
    filename: "/etc/passwd",
    input: "/etc/passwd",
    checkPathStart: false,
    detected: false,
  },
  { filename: "/etc/app/test.txt", input: "/etc/", detected: false },
  { filename: "test.txt", input: "test.txt", detected: false },
  { filename: "directory/test.txt", input: "directory/", detected: false },
];

for (const { filename, input, checkPathStart, detected } of filenameCases) {
  t.test(
    `${detected ? "it detects" : "it ignores"} ${JSON.stringify(filename)} with input ${JSON.stringify(input)} (checkPathStart: ${checkPathStart ?? true})`,
    async () => {
      const result = checkContextForPathTraversal({
        filename,
        operation: "operation",
        context: {
          ...unsafeContext.context,
          cachePathTraversal: undefined,
          query: { file: input },
        },
        checkPathStart,
      });

      if (detected) {
        t.match(result, { kind: "path_traversal", source: "query" });
      } else {
        t.same(result, undefined);
      }
    }
  );
}
