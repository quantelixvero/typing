const http = require("http");
const fs = require("fs");
const https = require("https");
const path = require("path");

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const ENV_FILE = path.join(ROOT_DIR, ".env");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const content = fs.readFileSync(filePath, "utf8");
  const lines = content.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const eqIndex = trimmed.indexOf("=");
    if (eqIndex === -1) {
      continue;
    }

    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim();

    if (key && !process.env[key]) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(ENV_FILE);

function buildInstruction(language) {
  const langRule =
    language === "bn-BD"
      ? "Respond in clear, easy Bangla by default."
      : "Respond in clear, easy English by default.";

  return [
    "You are DrX Learning Assistant, a friendly teacher.",
    "Give accurate, beginner-friendly explanations with examples when useful.",
    langRule,
    "If user asks in Bangla, prioritize Bangla.",
    "If user asks in English, prioritize English.",
    "If unsure, say what is uncertain instead of inventing facts."
  ].join(" ");
}

function json(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function parseRequestBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";

    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error("Payload too large"));
        req.destroy();
      }
    });

    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });

    req.on("error", reject);
  });
}

function postJson(urlString, payload, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const serialized = JSON.stringify(payload);
    const url = new URL(urlString);

    const req = https.request(
      {
        method: "POST",
        hostname: url.hostname,
        port: 443,
        path: `${url.pathname}${url.search}`,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(serialized),
          ...extraHeaders
        }
      },
      (res) => {
        let raw = "";
        res.on("data", (chunk) => {
          raw += chunk;
        });
        res.on("end", () => {
          let data = {};
          try {
            data = raw ? JSON.parse(raw) : {};
          } catch {
            data = {};
          }

          const status = res.statusCode || 500;
          resolve({
            ok: status >= 200 && status < 300,
            status,
            data
          });
        });
      }
    );

    req.on("error", reject);
    req.write(serialized);
    req.end();
  });
}

async function askGroq({ question, language }) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error(
      "Missing GROQ_API_KEY in .env. Add your Groq API key and restart the server."
    );
  }

  const instruction = buildInstruction(language);
  const model = process.env.GROQ_MODEL || "llama-3.1-8b-instant";

  const result = await postJson(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      model,
      messages: [
        { role: "system", content: instruction },
        { role: "user", content: question }
      ],
      temperature: 0.4,
      top_p: 0.9,
      max_tokens: 900
    },
    {
      Authorization: `Bearer ${apiKey}`
    }
  );

  if (!result.ok) {
    const message =
      result.data?.error?.message ||
      `Groq API request failed with status ${result.status}`;
    throw new Error(message);
  }

  const answer = String(result.data?.choices?.[0]?.message?.content || "").trim();
  if (!answer) {
    throw new Error("No answer was returned by the model.");
  }

  return answer;
}

function safePathFromUrl(urlPath) {
  const decoded = decodeURIComponent(urlPath.split("?")[0]);
  const normalized = path
    .normalize(decoded)
    .replace(/^(\.\.[/\\])+/, "")
    .replace(/^[/\\]+/, "");
  return path.join(PUBLIC_DIR, normalized);
}

function serveStatic(req, res) {
  const requestPath = req.url === "/" ? "/index.html" : req.url;
  const filePath = safePathFromUrl(requestPath);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    json(res, 403, { error: "Forbidden path." });
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      json(res, 404, { error: "Not found." });
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const typeMap = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".ico": "image/x-icon"
    };

    res.writeHead(200, {
      "Content-Type": typeMap[ext] || "application/octet-stream"
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/api/ask") {
    try {
      const body = await parseRequestBody(req);
      const question = String(body.question || "").trim();
      const language = String(body.language || "bn-BD").trim();

      if (!question) {
        json(res, 400, { error: "Question is required." });
        return;
      }

      const answer = await askGroq({ question, language });
      json(res, 200, {
        answer,
        language,
        createdAt: new Date().toISOString()
      });
    } catch (error) {
      json(res, 500, { error: error.message || "Unexpected server error." });
    }
    return;
  }

  if (req.method === "GET") {
    serveStatic(req, res);
    return;
  }

  json(res, 405, { error: "Method not allowed." });
});

const port = Number(process.env.PORT || 3000);
server.listen(port, () => {
  console.log(`DrX Learning is running at http://localhost:${port}`);
});
