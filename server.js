const express = require("express");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const PUBLIC_DIR = path.join(__dirname, "public");

app.disable("x-powered-by");

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  if (
    req.path.startsWith("/styles/") ||
    req.path.startsWith("/src/") ||
    req.path === "/data/contract.json"
  ) {
    res.setHeader("Cache-Control", "no-cache");
  }
  next();
});

app.use(express.static(PUBLIC_DIR, { extensions: ["html"] }));

app.use((req, res, next) => {
  if (req.method === "GET" && !path.extname(req.path)) {
    return res.sendFile(path.join(PUBLIC_DIR, "index.html"));
  }
  next();
});

app.listen(PORT, HOST, () => {
  console.log(`fireworks.xvis.cc running at http://${HOST}:${PORT}`);
});
