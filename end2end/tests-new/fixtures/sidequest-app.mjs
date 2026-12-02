import { createServer } from "node:http";
import { Readable } from "node:stream";
import { text } from "node:stream/consumers";

const server = createServer(async (req, res) => {
  res.writeHead(201).flushHeaders();
  res.end(await text(Readable.toWeb(req)));
});

server.listen(0, "127.0.0.1", () => {
  process.send(server.address().port);
});
