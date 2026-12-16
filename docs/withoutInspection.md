# `Zen.withoutInspection()`

```js
const Zen = require("@aikidosec/firewall");
const path = require("node:path");

const paths = Zen.withoutInspection(() =>
  trustedAssetManifest.map((asset) => path.resolve(assetsDir, asset))
);
```

Use `Zen.withoutInspection()` for a confirmed false positive in a small block of code you've verified is safe. Zen skips attack checks in the callback and in async work that inherits its context. Other code in the same request stays protected.

This skips the same checks as turning off protection for a route in the dashboard, including outbound hostname rules and IDOR checks. Zen still counts the request, applies rate limits, and tracks custom events. Unlike [`Zen.bypassRequest()`](./bypassRequest.md), it does not bypass the request.

The wrapper returns the callback's result. If an operation starts only when you await it, await it inside the callback so it runs in the same scope:

```js
const result = await Zen.withoutInspection(async () => {
  return await runTrustedOperation();
});
```
