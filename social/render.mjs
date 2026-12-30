// Screenshot the v2 card HTML with headless Chrome. Output is always 1080x1350.
// Dependency: Google Chrome or Chromium on PATH. ffmpeg is optional and used
// to downsample a 2x screenshot when it is installed.

import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, unlink, access, mkdtemp, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CARD_HEIGHT, CARD_WIDTH, cardHtml } from "./card.mjs";
import { ROOT } from "./jobs.mjs";

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "google-chrome",
  "google-chrome-stable",
  "chromium",
  "chromium-browser",
  "chrome",
].filter(Boolean);

function which(command) {
  if (command.includes("/") && existsSync(command)) return command;
  const result = spawnSync("which", [command], { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : "";
}

export function findChrome() {
  for (const candidate of CHROME_CANDIDATES) {
    const found = which(candidate);
    if (found) return found;
  }
  throw new Error("Google Chrome or Chromium is required to render social cards. Set CHROME_PATH if it is not on PATH.");
}

function contentType(file) {
  if (file.endsWith(".html")) return "text/html; charset=utf-8";
  if (file.endsWith(".ttf")) return "font/ttf";
  if (file.endsWith(".jpg") || file.endsWith(".jpeg")) return "image/jpeg";
  if (file.endsWith(".png")) return "image/png";
  if (file.endsWith(".css")) return "text/css; charset=utf-8";
  return "application/octet-stream";
}

async function serveSocial(html) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      if (url.pathname === "/card.html") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(html);
        return;
      }
      const safe = path.normalize(url.pathname).replace(/^\/+/, "");
      if (safe.includes("..")) {
        res.writeHead(400);
        res.end();
        return;
      }
      const file = path.join(ROOT, "social", safe);
      const body = await readFile(file);
      res.writeHead(200, { "content-type": contentType(file) });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return { server, port };
}

function run(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`${command} failed: ${result.stderr || result.stdout || result.status}`);
  }
  return result;
}

async function waitForStableFile(file, timeoutMs) {
  const start = Date.now();
  let lastSize = -1;
  let stableSince = 0;
  while (Date.now() - start < timeoutMs) {
    try {
      const info = await stat(file);
      if (info.size > 0 && info.size === lastSize) {
        if (!stableSince) stableSince = Date.now();
        if (Date.now() - stableSince >= 250) return;
      } else {
        lastSize = info.size;
        stableSince = 0;
      }
    } catch {
      lastSize = -1;
      stableSince = 0;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${file}`);
}

// Chrome talks to the local card server, so this cannot use spawnSync: that would
// block the event loop and leave Chrome waiting on a server that cannot answer.
// Some Chrome builds write the PNG and then hang on exit, so success is the file.
async function screenshot(chrome, url, dest, scale) {
  const profile = await mkdtemp(path.join(tmpdir(), "tarmac-card-"));
  const child = spawn(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--hide-scrollbars",
      `--user-data-dir=${profile}`,
      `--force-device-scale-factor=${scale}`,
      `--window-size=${CARD_WIDTH},${CARD_HEIGHT}`,
      "--virtual-time-budget=10000",
      `--screenshot=${dest}`,
      url,
    ],
    { stdio: ["ignore", "ignore", "pipe"] }
  );
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  try {
    await Promise.race([
      waitForStableFile(dest, 25000),
      new Promise((_, reject) => {
        child.on("error", reject);
        child.on("close", (code) => {
          if (code !== 0) reject(new Error(`Chrome exited ${code}: ${stderr}`));
        });
      }),
    ]);
    await waitForStableFile(dest, 5000);
  } finally {
    child.kill("SIGKILL");
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

async function ensurePngSize(src, dest) {
  const ffmpeg = which("ffmpeg");
  if (ffmpeg) {
    run(ffmpeg, ["-y", "-i", src, "-vf", `scale=${CARD_WIDTH}:${CARD_HEIGHT}:flags=lanczos`, "-frames:v", "1", dest]);
    return;
  }
  const python = which("python3");
  if (python) {
    const script = `
from pathlib import Path
try:
    from PIL import Image
except ImportError:
    raise SystemExit(2)
im = Image.open(${JSON.stringify(src)}).convert("RGB")
if im.size != (${CARD_WIDTH}, ${CARD_HEIGHT}):
    im = im.resize((${CARD_WIDTH}, ${CARD_HEIGHT}), Image.Resampling.LANCZOS)
im.save(${JSON.stringify(dest)}, "PNG", optimize=True)
`;
    const result = spawnSync(python, ["-c", script], { encoding: "utf8" });
    if (result.status === 0) return;
  }
  if (src !== dest) await writeFile(dest, await readFile(src));
}

export async function renderCard(model, dest) {
  const chrome = findChrome();
  const html = cardHtml(model);
  dest = path.resolve(dest);
  await mkdir(path.dirname(dest), { recursive: true });
  const { server, port } = await serveSocial(html);
  const raw = dest.replace(/\.png$/i, ".raw.png");
  try {
    const ffmpeg = which("ffmpeg");
    const scale = ffmpeg ? 2 : 1;
    await screenshot(chrome, `http://127.0.0.1:${port}/card.html`, raw, scale);
    if (scale === 2) await ensurePngSize(raw, dest);
    else await writeFile(dest, await readFile(raw));
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    await unlink(raw).catch(() => {});
  }
  await access(dest);
  return dest;
}

export function photoPath(file) {
  return path.join(ROOT, "social", "photos", file);
}

export function photoExists(file) {
  return existsSync(photoPath(file));
}
