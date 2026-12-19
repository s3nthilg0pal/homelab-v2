#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import readline from "node:readline";

function hashPassword(password) {
  if (!password) {
    throw new Error("Password cannot be empty");
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function readHiddenPrompt(promptText) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      resolve(fs.readFileSync(0, "utf8").replace(/\r?\n$/, ""));
      return;
    }

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stderr,
      terminal: true,
    });

    const stdin = process.stdin;
    const onData = (char) => {
      const s = char.toString("utf8");
      if (s === "\n" || s === "\r" || s === "\u0004") {
        stdin.removeListener("data", onData);
      } else {
        process.stderr.write("\x1b[2K\r" + promptText);
      }
    };

    process.stderr.write(promptText);
    stdin.on("data", onData);
    rl.question("", (answer) => {
      rl.close();
      process.stderr.write("\n");
      resolve(answer);
    });
    rl.on("SIGINT", () => {
      rl.close();
      reject(new Error("Aborted"));
    });
  });
}

const password = await readHiddenPrompt("Dashboard password: ");
process.stdout.write(`${hashPassword(password)}\n`);
