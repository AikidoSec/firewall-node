import * as t from "tap";
import { detectNoSQLInjection } from "./detectNoSQLInjection";
import { Context } from "../../agent/Context";

function createContext({
  query,
  headers,
  body,
  cookies,
  routeParams,
}: {
  query?: Context["query"];
  body?: Context["body"];
  headers?: Context["headers"];
  cookies?: Context["cookies"];
  routeParams?: Context["routeParams"];
}): Context {
  return {
    remoteAddress: "::1",
    method: "GET",
    url: "http://localhost:4000",
    query: query ? query : {},
    headers: headers ? headers : {},
    body: body,
    cookies: cookies ? cookies : {},
    routeParams: routeParams ? routeParams : {},
    source: "express",
    route: "/posts/:id",
  };
}

t.test("empty filter and request", async (t) => {
  t.same(detectNoSQLInjection(createContext({}), {}), {
    injection: false,
  });
});

t.test("ignores if filter is not an object", async (t) => {
  t.same(detectNoSQLInjection(createContext({}), "abc"), {
    injection: false,
  });
});

t.test("ignores if $and is not an array", async (t) => {
  t.same(detectNoSQLInjection(createContext({}), { $and: "abc" }), {
    injection: false,
  });
});

t.test("ignores if $or is not an array", async (t) => {
  t.same(detectNoSQLInjection(createContext({}), { $or: "abc" }), {
    injection: false,
  });
});

t.test("ignores if $nor is not an array", async (t) => {
  t.same(detectNoSQLInjection(createContext({}), { $nor: "abc" }), {
    injection: false,
  });
});

t.test("ignores if $nor an empty array", async (t) => {
  t.same(detectNoSQLInjection(createContext({}), { $nor: [] }), {
    injection: false,
  });
});

t.test("ignores if $not not an object", async (t) => {
  t.same(detectNoSQLInjection(createContext({}), { $not: "abc" }), {
    injection: false,
  });
});

t.test("filter with string value and empty request", async (t) => {
  t.same(
    detectNoSQLInjection(createContext({}), {
      title: { title: "title" },
    }),
    { injection: false }
  );
});

t.test("filter with $ne and empty request", async (t) => {
  t.same(
    detectNoSQLInjection(createContext({}), {
      title: { $ne: null },
    }),
    { injection: false }
  );
});

t.test("using $gt in query parameter", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        query: { title: { $gt: "" } },
      }),
      {
        title: { $gt: "" },
      }
    ),
    {
      injection: true,
      source: "query",
      pathsToPayload: [[{ type: "object", key: "title" }]],
      payload: { $gt: "" },
    }
  );
});

t.test("Safe filter", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        query: { title: "title" },
      }),
      {
        $and: [{ title: "title" }],
      }
    ),
    { injection: false }
  );
});

t.test("using $ne in body", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: { title: { $ne: null } },
      }),
      {
        title: { $ne: null },
      }
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[{ type: "object", key: "title" }]],
      payload: { $ne: null },
    }
  );
});

t.test("using $ne in body (different name)", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: { title: { $ne: null } },
      }),
      {
        myTitle: { $ne: null },
      }
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[{ type: "object", key: "title" }]],
      payload: { $ne: null },
    }
  );
});

t.test("using $ne in headers with different name", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: { title: { $ne: null } },
      }),
      {
        someField: { $ne: null },
      }
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[{ type: "object", key: "title" }]],
      payload: { $ne: null },
    }
  );
});

t.test("using $ne inside $and", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: { title: { $ne: null } },
      }),
      {
        $and: [
          {
            title: { $ne: null },
          },
          {
            published: true,
          },
        ],
      }
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[{ type: "object", key: "title" }]],
      payload: { $ne: null },
    }
  );
});

t.test("using $ne inside $or", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: { title: { $ne: null } },
      }),
      {
        $or: [
          {
            title: { $ne: null },
          },
          {
            published: true,
          },
        ],
      }
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[{ type: "object", key: "title" }]],
      payload: { $ne: null },
    }
  );
});

t.test("using $ne inside $nor", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: { title: { $ne: null } },
      }),
      {
        $nor: [
          {
            title: { $ne: null },
          },
          {
            published: true,
          },
        ],
      }
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[{ type: "object", key: "title" }]],
      payload: { $ne: null },
    }
  );
});

t.test("using $ne inside $not", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: { title: { $ne: null } },
      }),
      {
        $not: {
          title: { $ne: null },
        },
      }
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[{ type: "object", key: "title" }]],
      payload: { $ne: null },
    }
  );
});

t.test("using $ne nested in body", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: { nested: { nested: { $ne: null } } },
      }),
      {
        $not: {
          title: { $ne: null },
        },
      }
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [
        [
          { type: "object", key: "nested" },
          { type: "object", key: "nested" },
        ],
      ],
      payload: { $ne: null },
    }
  );
});

t.test("using $ne in JWT in headers", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        headers: {
          /**
           * JWT token with the following payload:
           * {
           *   "sub": "1234567890",
           *   "username": {
           *     "$ne": null
           *   },
           *   "iat": 1516239022
           * }
           */
          Authorization:
            "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwidXNlcm5hbWUiOnsiJG5lIjpudWxsfSwiaWF0IjoxNTE2MjM5MDIyfQ._jhGJw9WzB6gHKPSozTFHDo9NOHs3CNOlvJ8rWy6VrQ",
        },
      }),
      {
        username: { $ne: null },
      }
    ),
    {
      injection: true,
      source: "headers",
      pathsToPayload: [
        [
          { type: "object", key: "Authorization" },
          { type: "jwt" },
          { type: "object", key: "username" },
        ],
      ],
      payload: { $ne: null },
    }
  );
});

t.test("using $ne in JWT in bearer header", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        headers: {
          /**
           * JWT token with the following payload:
           * {
           *   "sub": "1234567890",
           *   "username": {
           *     "$ne": null
           *   },
           *   "iat": 1516239022
           * }
           */
          Authorization:
            "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwidXNlcm5hbWUiOnsiJG5lIjpudWxsfSwiaWF0IjoxNTE2MjM5MDIyfQ._jhGJw9WzB6gHKPSozTFHDo9NOHs3CNOlvJ8rWy6VrQ",
        },
      }),
      {
        username: { $ne: null },
      }
    ),
    {
      injection: true,
      source: "headers",
      pathsToPayload: [
        [
          { type: "object", key: "Authorization" },
          { type: "jwt" },
          { type: "object", key: "username" },
        ],
      ],
      payload: { $ne: null },
    }
  );
});

t.test("using $ne in JWT in cookies", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        cookies: {
          /**
           * JWT token with the following payload:
           * {
           *   "sub": "1234567890",
           *   "username": {
           *     "$ne": null
           *   },
           *   "iat": 1516239022
           * }
           */
          session:
            "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwidXNlcm5hbWUiOnsiJG5lIjpudWxsfSwiaWF0IjoxNTE2MjM5MDIyfQ._jhGJw9WzB6gHKPSozTFHDo9NOHs3CNOlvJ8rWy6VrQ",
        },
      }),
      {
        username: { $ne: null },
      }
    ),
    {
      injection: true,
      source: "cookies",
      pathsToPayload: [
        [
          { type: "object", key: "session" },
          { type: "jwt" },
          { type: "object", key: "username" },
        ],
      ],
      payload: { $ne: null },
    }
  );
});

t.test("JWT lookalike", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        cookies: {
          session:
            "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwidXNlcm5hbW!iOnsiJG5lIjpudWxsfSwiaWF0IjoxNTE2MjM5MDIyfQ._jhGJw9WzB6gHKPSozTFHDo9NOHs3CNOlvJ8rWy6VrQ",
        },
      }),
      {
        username: { $ne: null },
      }
    ),
    {
      injection: false,
    }
  );
});

t.test("using $gt in query parameter", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        query: { age: { $gt: "21" } },
      }),
      {
        age: { $gt: "21" },
      }
    ),
    {
      injection: true,
      source: "query",
      pathsToPayload: [[{ type: "object", key: "age" }]],
      payload: { $gt: "21" },
    }
  );
});

t.test("using $gt and $lt in query parameter", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: { age: { $gt: "21", $lt: "100" } },
      }),
      {
        age: { $gt: "21", $lt: "100" },
      }
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[{ type: "object", key: "age" }]],
      payload: { $gt: "21", $lt: "100" },
    }
  );
});

t.test("using $gt and $lt in query parameter (different name)", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: { age: { $gt: "21", $lt: "100" } },
      }),
      {
        myAge: { $gt: "21", $lt: "100" },
      }
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[{ type: "object", key: "age" }]],
      payload: { $gt: "21", $lt: "100" },
    }
  );
});

t.test("using $gt and $lt in query parameter (nested)", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: {
          nested: {
            nested: { age: { $gt: "21", $lt: "100" } },
          },
        },
      }),
      {
        $and: [
          {
            someAgeField: { $gt: "21", $lt: "100" },
          },
        ],
      }
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [
        [
          { type: "object", key: "nested" },
          { type: "object", key: "nested" },
          { type: "object", key: "age" },
        ],
      ],
      payload: { $gt: "21", $lt: "100" },
    }
  );
});

t.test("using $gt and $lt in query parameter (root)", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: {
          $and: [
            {
              someAgeField: { $gt: "21", $lt: "100" },
            },
          ],
        },
      }),
      {
        $and: [
          {
            someAgeField: { $gt: "21", $lt: "100" },
          },
        ],
      }
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[]],
      payload: { $and: [{ someAgeField: { $gt: "21", $lt: "100" } }] },
    }
  );
});

t.test("$where", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: {
          $and: [
            {
              $where: "sleep(1000)",
            },
          ],
        },
      }),
      {
        $and: [
          {
            $where: "sleep(1000)",
          },
        ],
      }
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[]],
      payload: {
        $and: [
          {
            $where: "sleep(1000)",
          },
        ],
      },
    }
  );
});

t.test("array body", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: [
          {
            $where: "sleep(1000)",
          },
        ],
      }),
      {
        $and: [
          {
            $where: "sleep(1000)",
          },
        ],
      }
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[{ type: "array", index: 0 }]],
      payload: { $where: "sleep(1000)" },
    }
  );
});

t.test("safe email + password", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: {
          email: "email",
          password: "password",
        },
      }),
      {
        email: "email",
        password: "password",
      }
    ),
    { injection: false }
  );
});

t.test("it checks route params", async () => {
  t.same(
    detectNoSQLInjection(
      createContext({
        routeParams: { id: "123" },
      }),
      {
        id: "123",
      }
    ),
    { injection: false }
  );
});

t.test("it flags pipeline aggregations", async () => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: [
          {
            $lookup: {
              from: "users",
              localField: "Dummy-IdontExist",
              foreignField: "Dummy-IdontExist",
              as: "user_docs",
            },
          },
          {
            $limit: 1,
          },
        ],
      }),
      [
        {
          $lookup: {
            from: "users",
            localField: "Dummy-IdontExist",
            foreignField: "Dummy-IdontExist",
            as: "user_docs",
          },
        },
        {
          $limit: 1,
        },
      ]
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[{ type: "array", index: 0 }]],
      payload: {
        $lookup: {
          from: "users",
          localField: "Dummy-IdontExist",
          foreignField: "Dummy-IdontExist",
          as: "user_docs",
        },
      },
    }
  );

  t.same(
    detectNoSQLInjection(
      createContext({
        body: {
          username: {
            $gt: "",
          },
        },
      }),
      [
        {
          $match: {
            username: {
              $gt: "",
            },
          },
        },
        {
          $group: {
            _id: "$username",
            count: { $sum: 1 },
          },
        },
      ]
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[{ type: "object", key: "username" }]],
      payload: {
        $gt: "",
      },
    }
  );
});

t.test("it ignores safe pipeline aggregations", async () => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: {
          username: "admin",
        },
      }),
      [
        {
          $match: {
            username: "admin",
          },
        },
        {
          $group: {
            _id: "$username",
            count: { $sum: 1 },
          },
        },
      ]
    ),
    {
      injection: false,
    }
  );
});

t.test("detects root injection", async () => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: {
          username: "admin",
          $where: "test",
        },
      }),
      { username: "admin", $where: "test" }
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[]],
      payload: { $where: "test" },
    }
  );
});

t.test("detects injection", async () => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: {
          username: "admin",
          test: { $ne: "", hello: "world" },
        },
      }),
      { username: "admin", test: { $ne: "", hello: "world" } }
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[{ type: "object", key: "test" }]],
      payload: { $ne: "" },
    }
  );
});

t.test("it does not detect", async () => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: {
          username: "admin",
          password: "test",
        },
      }),
      { username: "admin", password: "test" }
    ),
    {
      injection: false,
    }
  );
});

t.test("$where js inject sleep", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: { name: "a' && sleep(2000) && 'b" },
      }),
      {
        $where: "this.name === 'a' && sleep(2000) && 'b'",
      }
    ),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[{ type: "object", key: "name" }]],
      payload: { $where: "this.name === 'a' && sleep(2000) && 'b'" },
    }
  );
});

t.test("does not detect if not a string (js injection)", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: { test: 123 },
      }),
      {
        $where: "this.name === 123",
      }
    ),
    {
      injection: false,
    }
  );
});

t.test("$where js inject with array in request", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        query: { name: ["a' /*", "*/ && sleep(2000) && 'b"] },
      }),
      {
        $where: "this.name === 'a' /*,*/ && sleep(2000) && 'b'",
      }
    ),
    {
      injection: true,
      source: "query",
      pathsToPayload: [[{ type: "object", key: "name" }]],
      payload: { $where: "this.name === 'a' /*,*/ && sleep(2000) && 'b'" },
    }
  );
});

t.test("$where js inject with array in request in nested field", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        query: { name: ["a' /*", "*/ && sleep(2000) && 'b"] },
      }),
      {
        test: {
          $where: "this.name === 'a' /*,*/ && sleep(2000) && 'b'",
        },
      }
    ),
    {
      injection: true,
      source: "query",
      pathsToPayload: [[{ type: "object", key: "name" }]],
      payload: { $where: "this.name === 'a' /*,*/ && sleep(2000) && 'b'" },
    }
  );
});

t.test(
  "detects injection when app merges user operators with its own $ keys",
  async (t) => {
    t.same(
      detectNoSQLInjection(
        createContext({
          body: { username: { $ne: null } },
        }),
        {
          title: { $ne: null, $exists: true },
        }
      ),
      {
        injection: true,
        source: "body",
        pathsToPayload: [[{ type: "object", key: "username" }]],
        payload: { $ne: null, $exists: true },
      }
    );
  }
);

t.test(
  "detects injection when app prepends its own $ key before user operators",
  async (t) => {
    t.same(
      detectNoSQLInjection(
        createContext({
          body: { username: { $gt: "" } },
        }),
        {
          title: { $exists: true, $gt: "" },
        }
      ),
      {
        injection: true,
        source: "body",
        pathsToPayload: [[{ type: "object", key: "username" }]],
        payload: { $exists: true, $gt: "" },
      }
    );
  }
);

t.test(
  "does not flag when user operator value differs from filter operator value",
  async (t) => {
    t.same(
      detectNoSQLInjection(
        createContext({
          body: { username: { $ne: "different" } },
        }),
        {
          title: { $ne: null, $exists: true },
        }
      ),
      { injection: false }
    );
  }
);

t.test(
  "detects injection when app adds a non-$ key to a $ operator's subobject",
  async (t) => {
    t.same(
      detectNoSQLInjection(
        createContext({
          body: { field: { $elemMatch: { $gt: 5 } } },
        }),
        {
          items: { $elemMatch: { $gt: 5, verified: true } },
        }
      ),
      {
        injection: true,
        source: "body",
        pathsToPayload: [
          [
            { type: "object", key: "field" },
            { type: "object", key: "$elemMatch" },
          ],
        ],
        payload: { $gt: 5 },
      }
    );
  }
);

t.test("does not flag when user sends empty object", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: { username: {} },
      }),
      {
        title: { $exists: true },
      }
    ),
    { injection: false }
  );
});

t.test("does not flag when user object has only non-$ keys", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        body: { username: { name: "alice" } },
      }),
      {
        title: { $exists: true },
      }
    ),
    { injection: false }
  );
});

t.test(
  "does not flag when user $ key is absent from filter operators",
  async (t) => {
    t.same(
      detectNoSQLInjection(
        createContext({
          body: { username: { $ne: null } },
        }),
        {
          title: { $exists: true },
        }
      ),
      { injection: false }
    );
  }
);

t.test(
  "does not flag when filter only uses a subset of user operators",
  async (t) => {
    t.same(
      detectNoSQLInjection(
        createContext({
          body: { username: { $ne: null, $gt: 0 } },
        }),
        {
          title: { $ne: null },
        }
      ),
      { injection: false }
    );
  }
);

t.test(
  "does not flag when app ignores user operators and uses hardcoded filter",
  async (t) => {
    t.same(
      detectNoSQLInjection(
        createContext({
          body: { username: { $ne: null } },
        }),
        {
          username: "hardcoded",
        }
      ),
      { injection: false }
    );
  }
);

t.test("not a valid injection attempt", async (t) => {
  t.same(
    detectNoSQLInjection(
      createContext({
        query: { name: ["a'", " && sleep(2000) && 'b"] },
      }),
      {
        $where: "this.name === 'a' && sleep(2000) && 'b'",
      }
    ),
    {
      injection: false,
    }
  );
});

t.test(
  "object with many $-prefixed keys does not block the event loop",
  async (t) => {
    const body: Record<string, unknown> = {};
    for (let i = 0; i < 10000; i++) {
      body[`$key${i}`] = 1;
    }

    const start = performance.now();
    const result = detectNoSQLInjection(createContext({ body }), {
      title: { $ne: null },
    });
    const duration = performance.now() - start;

    t.same(result, { injection: false });
    t.ok(duration < 500, `took too long: ${Math.round(duration)}ms`);
  }
);

t.test("__proto__ keys in user input do not pollute prototypes", async (t) => {
  const body = JSON.parse(
    '{"__proto__": {"$polluted": 1}, "$__proto__": {"x": 1}, "$ne": null}'
  );

  t.same(
    detectNoSQLInjection(createContext({ body }), { title: { $ne: null } }),
    { injection: false }
  );

  const body2 = JSON.parse('{"__proto__": {"$polluted": 1}, "$ne": null}');
  t.same(
    detectNoSQLInjection(createContext({ body: body2 }), {
      title: { $ne: null },
    }),
    {
      injection: true,
      source: "body",
      pathsToPayload: [[]],
      payload: { $ne: null },
    }
  );

  t.equal(({} as Record<string, unknown>)["$polluted"], undefined);
  t.equal(Object.getPrototypeOf({}), Object.prototype);
  t.same(Object.keys(Object.prototype), []);
});

t.test(
  "deeply nested filter does not throw a stack overflow",
  { timeout: 30 * 1000 },
  async (t) => {
    let filter: Record<string, unknown> = { a: 1 };
    for (let i = 0; i < 20000; i++) {
      filter = { a: filter };
    }

    t.doesNotThrow(() => {
      detectNoSQLInjection(createContext({ body: { a: "b" } }), filter);
    });
  }
);

t.test(
  "deeply nested array filter does not throw a stack overflow",
  { timeout: 30 * 1000 },
  async (t) => {
    let filter: unknown[] = [1];
    for (let i = 0; i < 20000; i++) {
      filter = [filter];
    }

    t.doesNotThrow(() => {
      detectNoSQLInjection(createContext({ body: { a: "b" } }), filter);
    });
  }
);
