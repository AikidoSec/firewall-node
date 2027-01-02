# `Zen.withoutInspection()`

Most apps won't need `Zen.withoutInspection()`. Use it only for a confirmed false positive, when Zen flags an operation you've verified is safe. Keep the callback small: Zen skips attack checks for the callback and async work started there. The rest of the request stays protected.

```js
const result = Zen.withoutInspection(() => {
  return runVerifiedSafeOperation();
});
```

Inside the callback, Zen does not detect or block attacks, or run [IDOR checks](./idor-protection.md). These are the same checks that stop when you turn off protection for a route in the dashboard. Outbound hostname rules stay active.

The wrapper returns whatever the callback returns. If you use a query builder like Drizzle, await the query inside the callback. If you return the builder and await it later, the query runs outside the callback's scope and Zen checks it as usual.

```js
const rows = await Zen.withoutInspection(async () => {
  return await db.select().from(products);
});
```
