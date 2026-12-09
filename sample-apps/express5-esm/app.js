import Zen from "@aikidosec/firewall";
import express from "express";
import http from "node:http";
import https from "node:https";
import { readdir } from "node:fs";

import "@aikidosec/firewall/nopp";

const app = express();

Zen.addExpressMiddleware(app);

app.get("/", (req, res) => {
  res.send("Hello, world!");
});

app.get("/track-custom-events/:requestId", (req, res) => {
  for (let i = 0; i < 30; i++) {
    Zen.track(`${req.params.requestId}-${i}`);
  }
  res.send("Events tracked");
});

app.get("/http-request", async (req, res) => {
  const url = req.query.url;
  if (!url) {
    return res.status(400).send("Missing 'url' parameter");
  }

  const statusCode = await new Promise((resolve, reject) => {
    const protocol = url.startsWith("https") ? https : http;
    protocol
      .get(url, (response) => {
        response.resume();
        resolve(response.statusCode);
      })
      .on("error", reject);
  });
  res.json({ method: "http.request", status: statusCode });
});

app.get("/error-signals/throws", () => {
  throw new Error("error-signals: thrown");
});

app.get("/error-signals/next-error", (req, res, next) => {
  next(new Error("error-signals: passed to next"));
});

app.get("/error-signals/handled-400", (req, res, next) => {
  next(new Error("error-signals: handled 400"));
});

app.use("/error-signals/handled-400", (err, req, res, next) => {
  res.status(400).send("bad request");
});

app.get("/error-signals/attack", (req, res) => {
  readdir(req.query.directory, () => {
    res.send("ok");
  });
});

const router = express.Router();

router.get("/files/:directory", (req, res) => {
  readdir(req.params.directory, (err) => {
    if (err) {
      return res.status(500).send(err.message);
    }
    res.json({ ok: true });
  });
});

app.use("/api", router);

const port = parseInt(process.argv[2], 10) || 4000;

app.listen(port, () => {
  console.log(`Listening on port ${port}`);
});
