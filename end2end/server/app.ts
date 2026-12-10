// This is an insecure mock server for testing purposes

import express from "express";
import { getConfig } from "./src/handlers/getConfig.ts";
import { captureEvent } from "./src/handlers/captureEvent.ts";
import { listEvents } from "./src/handlers/listEvents.ts";
import { createApp } from "./src/handlers/createApp.ts";
import { checkToken } from "./src/middleware/checkToken.ts";
import { updateConfig } from "./src/handlers/updateConfig.ts";
import { lists } from "./src/handlers/lists.ts";
import { updateIPLists } from "./src/handlers/updateLists.ts";
import { realtimeConfig } from "./src/handlers/realtimeConfig.ts";
import { stream, disconnectStreams } from "./src/handlers/stream.ts";
import { deleteApp } from "./src/handlers/deleteApp.ts";
import { registerSidequest } from "./src/handlers/sidequest.ts";
import { captureSignals, listSignals } from "./src/handlers/signals.ts";

const app = express();
app.set("trust proxy", false);
app.set("x-powered-by", false);

const port = process.env.PORT || 3000;

app.use(express.json());

app.get("/api/runtime/config", checkToken, getConfig);
app.post("/api/runtime/config", checkToken, updateConfig);

// Realtime polling endpoint
app.get("/config", checkToken, realtimeConfig);
app.get("/api/runtime/stream", checkToken, stream);
app.post("/api/runtime/stream/disconnect", checkToken, disconnectStreams);

app.get("/api/runtime/events", checkToken, listEvents);
app.post("/api/runtime/events", checkToken, captureEvent);

app.get("/api/runtime/signals", checkToken, listSignals);
app.post("/api/runtime/signals", checkToken, captureSignals);

app.get("/api/runtime/firewall/lists", checkToken, lists);
app.post("/api/runtime/firewall/lists", checkToken, updateIPLists);

registerSidequest(app);

app.post("/api/runtime/apps", createApp);
app.delete("/api/runtime/apps", checkToken, deleteApp);

app.listen(port, () => {
  console.log(`Server is running on port ${port}`);
});
