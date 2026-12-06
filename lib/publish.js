const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const PERMISSION_CODES = new Set([50001, 50013]);

function publishNonce(draftId) {
  return String(draftId).slice(-25);
}

function isPermissionError(error) {
  return Boolean(error) && PERMISSION_CODES.has(Number(error.code));
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

function lockPath(key, dir = os.tmpdir()) {
  const safe = String(key || "default").replace(/[^A-Za-z0-9_-]/g, "");
  return path.join(dir, `leafy-goose-${safe}.lock`);
}

function acquireLock(key, { dir } = {}) {
  const file = lockPath(key, dir);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(file, String(process.pid), { flag: "wx" });
      return () => {
        try {
          if (fs.readFileSync(file, "utf8").trim() === String(process.pid)) fs.unlinkSync(file);
        } catch {}
      };
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const pid = Number(fs.readFileSync(file, "utf8").trim());
      if (pid && pid !== process.pid && isAlive(pid)) {
        throw new Error(`Leafy Goose is already running (pid ${pid}). Stop it before starting another copy, or two bots will answer every click.`);
      }
      fs.unlinkSync(file);
    }
  }
  throw new Error(`Could not create the lock file ${file}`);
}

module.exports = { publishNonce, isPermissionError, acquireLock, lockPath };
