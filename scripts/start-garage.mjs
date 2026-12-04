#!/usr/bin/env node
// Start the local Garage S3 service and wait until its S3 API answers.
// Uses the container runtime directly so it works with Podman without the
// compose plugin; deploy/garage/compose.yaml documents the same service.
// Written in plain Node so `moon run root:all` works on Windows and Linux
// without Bash, sed, openssl or curl.
//
// Garage is optional for local development: if no container daemon is
// reachable, credentials are still generated (the API needs them at startup)
// and this script warns and exits successfully so the API and web app start.
// Pass --strict to make an unavailable Garage a hard failure instead.

import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "deploy", "garage");
const envFile = path.join(dir, "generated.env");
const configFile = path.join(dir, "generated.toml");
const container = "lodestone-garage";
const strict = process.argv.includes("--strict");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Prefer the configured runtime, then the usual CLIs available on PATH. */
function findRuntime() {
  const candidates = [process.env.CONTAINER_RUNTIME, "podman", "docker"]
    .filter(Boolean)
    .filter((candidate, index, all) => all.indexOf(candidate) === index);
  for (const candidate of candidates) {
    try {
      execFileSync(candidate, ["--version"], { stdio: "ignore" });
      return candidate;
    } catch {
      // Try the next one.
    }
  }
  console.error(
    "No container runtime found. Install Podman or Docker, or set " +
      "CONTAINER_RUNTIME to the name of your container CLI.",
  );
  process.exit(1);
}

const runtime = findRuntime();

function containerExists() {
  try {
    execFileSync(runtime, ["container", "exists", container], {
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

/** Run a best-effort command (start/rm may fail for a stopped/absent one). */
function tryRun(args) {
  try {
    execFileSync(runtime, args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** Run a command and let its diagnostics reach the terminal. */
function runVisible(args) {
  try {
    execFileSync(runtime, args, { stdio: "inherit" });
    return true;
  } catch {
    return false;
  }
}

function skipGarage(reason) {
  console.warn(`Warning: ${reason}`);
  if (strict) {
    process.exit(1);
  }
  console.warn(
    "Continuing without Garage. Profile picture uploads need a running " +
      `container; start Docker/Podman and run 'moon run root:garage' later.`,
  );
  process.exit(0);
}

function hex(bytes) {
  return randomBytes(bytes).toString("hex");
}

if (!existsSync(envFile)) {
  if (containerExists()) {
    console.error(
      `Garage is running but ${envFile} is missing. Recover the key with`,
    );
    console.error(`  ${runtime} exec ${container} /garage key info`);
    console.error("or remove the Garage volumes and start again.");
    process.exit(1);
  }
  const secrets = [
    `GARAGE_DEFAULT_ACCESS_KEY=GK${hex(16)}`,
    `GARAGE_DEFAULT_SECRET_KEY=${hex(32)}`,
    "GARAGE_DEFAULT_BUCKET=lodestone",
    `GARAGE_RPC_SECRET=${hex(32)}`,
    `GARAGE_ADMIN_TOKEN=${hex(32)}`,
    `GARAGE_METRICS_TOKEN=${hex(32)}`,
  ];
  writeFileSync(envFile, `${secrets.join("\n")}\n`, { mode: 0o600 });
  console.log(`Generated local Garage credentials in ${envFile}`);
}

const env = Object.fromEntries(
  readFileSync(envFile, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.includes("="))
    .map((line) => {
      const separator = line.indexOf("=");
      return [line.slice(0, separator), line.slice(separator + 1)];
    }),
);

const template = readFileSync(path.join(dir, "garage.toml"), "utf8");
const rendered = template
  .replaceAll("${GARAGE_RPC_SECRET}", env.GARAGE_RPC_SECRET ?? "")
  .replaceAll("${GARAGE_ADMIN_TOKEN}", env.GARAGE_ADMIN_TOKEN ?? "")
  .replaceAll("${GARAGE_METRICS_TOKEN}", env.GARAGE_METRICS_TOKEN ?? "");
writeFileSync(configFile, rendered, { mode: 0o600 });

async function s3Ready() {
  try {
    const signal =
      typeof AbortSignal.timeout === "function"
        ? AbortSignal.timeout(2000)
        : undefined;
    const response = await fetch("http://127.0.0.1:3900/", { signal });
    return response.status === 200 || response.status === 403;
  } catch {
    return false;
  }
}

if (await s3Ready()) {
  console.log("Garage S3 already ready on http://127.0.0.1:3900 (bucket: lodestone)");
  process.exit(0);
}

let daemon = tryRun(["info"]);

// On Windows, Docker Desktop is often installed but not running. Start it and
// give the engine a chance to come up before giving up on Garage.
if (!daemon && process.platform === "win32" && runtime.toLowerCase() === "docker") {
  const desktop = [
    process.env.PROGRAMFILES,
    process.env["PROGRAMFILES(X86)"],
  ]
    .filter(Boolean)
    .map((base) => path.join(base, "Docker", "Docker", "Docker Desktop.exe"))
    .find(existsSync);
  if (desktop) {
    console.log("Docker Desktop is not running; starting it...");
    try {
      execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `Start-Process -FilePath '${desktop.replaceAll("'", "''")}'`,
        ],
        { stdio: "ignore" },
      );
    } catch {
      // The CLI will report the daemon failure below.
    }
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await sleep(1000);
      if (tryRun(["info"])) {
        daemon = true;
        break;
      }
    }
  }
}

if (!daemon) {
  skipGarage(`${runtime} is installed but its daemon is not reachable.`);
}

if (containerExists() && tryRun(["start", container])) {
  console.log("Restarted existing Garage container");
} else {
  tryRun(["rm", "--force", container]);
  // Podman and Docker on Windows both accept forward-slash bind sources.
  const mount = configFile.replace(/\\/g, "/");
  const started = runVisible([
    "run",
    "--detach",
    "--name",
    container,
    "--restart",
    "unless-stopped",
    "--publish",
    "3900:3900",
    "--publish",
    "3903:3903",
    "--volume",
    "lodestone-garage-meta:/var/lib/garage/meta",
    "--volume",
    "lodestone-garage-data:/var/lib/garage/data",
    "--volume",
    `${mount}:/etc/garage.toml:ro`,
    "--env",
    `GARAGE_DEFAULT_ACCESS_KEY=${env.GARAGE_DEFAULT_ACCESS_KEY ?? ""}`,
    "--env",
    `GARAGE_DEFAULT_SECRET_KEY=${env.GARAGE_DEFAULT_SECRET_KEY ?? ""}`,
    "--env",
    `GARAGE_DEFAULT_BUCKET=${env.GARAGE_DEFAULT_BUCKET ?? "lodestone"}`,
    "docker.io/dxflrs/garage:v2.6.0",
    "/garage",
    "server",
    "--single-node",
    "--default-bucket",
  ]);
  if (!started) {
    skipGarage(`Could not start the Garage container with ${runtime}.`);
  }
}

for (let attempt = 0; attempt < 60; attempt += 1) {
  if (await s3Ready()) {
    console.log("Garage S3 ready on http://127.0.0.1:3900 (bucket: lodestone)");
    process.exit(0);
  }
  await sleep(1000);
}

skipGarage(`Garage did not become ready in time. Check: ${runtime} logs ${container}`);
