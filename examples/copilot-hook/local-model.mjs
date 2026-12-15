import { once } from "node:events";
import { createServer } from "node:http";
import { json } from "node:stream/consumers";

const tool = {
  function: {
    arguments: JSON.stringify({
      command: "touch marker.txt",
      description: "Create a disposable marker",
    }),
    name: "bash",
  },
  id: "call_marker",
  index: 0,
  type: "function",
};

function chunk(delta, finish_reason = null) {
  const data = {
    choices: [{ delta, finish_reason, index: 0 }],
    created: Math.floor(Date.now() / 1000),
    id: "chatcmpl-marker",
    model: "gpt-4o",
    object: "chat.completion.chunk",
  };
  return `data: ${JSON.stringify(data)}\n\n`;
}

// Only the first response can request a command. No prompts leave this machine.
export async function localModel() {
  let dispatched = false;
  let result;
  const server = createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
      res.writeHead(404).end();
      return;
    }
    try {
      const { messages } = await json(req);
      result ??= messages.find((m) => m.role === "tool")?.content;
      const delta = dispatched ? { content: "Done" } : { tool_calls: [tool] };
      const finish = dispatched ? "stop" : "tool_calls";
      dispatched = true;
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(
        chunk({ role: "assistant", ...delta }) +
          chunk({}, finish) +
          "data: [DONE]\n\n"
      );
    } catch {
      res.writeHead(400).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    close() {
      server.close();
      server.closeAllConnections();
    },
    result: () => result,
    url: `http://127.0.0.1:${server.address().port}/v1`,
  };
}
