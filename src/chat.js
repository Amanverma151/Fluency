import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { buildSystemPrompt } from "./persona.js";
import { runDebrief, debriefToMarkdown } from "./debrief.js";
import { MODEL, FALLBACK, CHAT_EFFORT } from "./config.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(ROOT, "data");
const SESSIONS = path.join(ROOT, "sessions");
const MEMORY_FILE = path.join(DATA, "memory.json");
const PHRASEBOOK_FILE = path.join(DATA, "phrasebook.json");

const c = {
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
  jake: (s) => `\x1b[36m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  red: (s) => `\x1b[31m${s}\x1b[0m`,
};

const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
};
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
};

const client = new Anthropic();
const memory = readJson(MEMORY_FILE, []);
const system = buildSystemPrompt(memory);
const messages = []; // what the API sees
const transcript = []; // what the debrief sees: [{ who, text }]

// Sends the conversation to Jake and streams his reply to the terminal.
async function jakeReplies() {
  process.stdout.write(c.jake(c.bold("Jake: ")));
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: CHAT_EFFORT },
    cache_control: { type: "ephemeral" },
    ...FALLBACK,
    system,
    messages,
  });
  stream.on("text", (delta) => process.stdout.write(c.jake(delta)));
  const reply = await stream.finalMessage();
  process.stdout.write("\n\n");

  if (reply.stop_reason === "refusal") {
    console.log(c.dim("(Jake couldn't reply to that one. Try saying it another way.)\n"));
    return false;
  }
  // Keep the full content (not just the text) so the history stays valid.
  messages.push({ role: "assistant", content: reply.content });
  const text = reply.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
  transcript.push({ who: "Jake", text });
  return true;
}

function explainError(err) {
  if (err instanceof Anthropic.AuthenticationError || /credentials|api.?key|auth/i.test(String(err?.message))) {
    console.log(c.red("\nCouldn't connect to Claude: no valid credentials found."));
    console.log("Set your API key first, then run the chat again:");
    console.log(c.bold('  $env:ANTHROPIC_API_KEY = "sk-ant-..."'));
    console.log(c.dim("  (Get a key at https://platform.claude.com/settings/keys)\n"));
    process.exit(1);
  }
  if (err instanceof Anthropic.RateLimitError) {
    console.log(c.red("\nToo many requests right now. Wait a few seconds and try again.\n"));
  } else if (err instanceof Anthropic.APIError) {
    console.log(c.red(`\nSomething went wrong talking to Claude (${err.status ?? "network"}): ${err.message}\n`));
  } else {
    console.log(c.red(`\nSomething went wrong: ${err?.message ?? err}\n`));
  }
}

function printDebrief(d) {
  const line = c.dim("─".repeat(50));
  console.log(`\n${line}\n${c.bold("  How'd you do?")}\n${line}\n`);
  console.log(c.bold(c.yellow("Fix these")));
  if (!d.mistakes.length) console.log("  No real mistakes this time. Nice.");
  for (const m of d.mistakes) {
    console.log(`  ${c.red("✗")} ${m.you_said}`);
    console.log(`  ${c.green("✓")} ${m.correct}`);
    console.log(c.dim(`    ${m.why}`));
    console.log();
  }
  if (d.sound_more_native.length) {
    console.log(c.bold(c.yellow("\nSound more native")));
    for (const n of d.sound_more_native) {
      console.log(`  You:    ${n.you_said}`);
      console.log(`  Native: ${c.green(n.native)}\n`);
    }
  }
  if (d.slang_from_jake.length) {
    console.log(c.bold(c.yellow("\nSlang and expressions from Jake")));
    for (const s of d.slang_from_jake) {
      console.log(`  ${c.jake(c.bold(s.phrase))}: ${s.meaning}`);
      console.log(c.dim(`    e.g. ${s.example}`));
    }
  }
  console.log(c.bold(c.yellow("\nNice work")));
  console.log(`  ${d.nice_work}\n`);
}

function saveSession(debrief) {
  const now = new Date();
  const stamp = now.toISOString().slice(0, 16).replace(/[:T]/g, "-");
  fs.mkdirSync(SESSIONS, { recursive: true });
  const chat = transcript.map((t) => `**${t.who}:** ${t.text}`).join("\n\n");
  const body = debrief ? `${debriefToMarkdown(debrief, now.toLocaleString())}\n---\n\n## Transcript\n\n${chat}\n` : `# Chat with Jake, ${now.toLocaleString()}\n\n${chat}\n`;
  const file = path.join(SESSIONS, `${stamp}.md`);
  fs.writeFileSync(file, body);
  return file;
}

function savePhrases(debrief) {
  const book = readJson(PHRASEBOOK_FILE, []);
  const seen = new Set(book.map((p) => p.phrase.toLowerCase()));
  const date = new Date().toISOString().slice(0, 10);
  for (const s of debrief.slang_from_jake) {
    if (!seen.has(s.phrase.toLowerCase())) book.push({ ...s, added: date });
  }
  for (const n of debrief.sound_more_native) {
    if (!seen.has(n.native.toLowerCase())) book.push({ phrase: n.native, meaning: `Instead of "${n.you_said}"`, example: "", added: date });
  }
  writeJson(PHRASEBOOK_FILE, book);
  return book.length;
}

function showPhrasebook() {
  const book = readJson(PHRASEBOOK_FILE, []);
  if (!book.length) return console.log(c.dim("\nYour phrasebook is empty. Finish a chat with /end to start filling it.\n"));
  console.log(c.bold(`\nYour phrasebook (latest ${Math.min(20, book.length)} of ${book.length})`));
  for (const p of book.slice(-20)) console.log(`  ${c.jake(c.bold(p.phrase))}: ${p.meaning}`);
  console.log();
}

async function finish(rl, withDebrief) {
  rl.close();
  const userTurns = transcript.filter((t) => t.who === "You").length;
  if (!withDebrief || userTurns === 0) {
    if (userTurns) console.log(c.dim(`\nChat saved to ${saveSession(null)}`));
    console.log(c.dim("Later!\n"));
    process.exit(0);
  }
  console.log(c.dim("\nPutting together your debrief..."));
  try {
    const debrief = await runDebrief(client, transcript, memory);
    printDebrief(debrief);
    writeJson(MEMORY_FILE, debrief.memory);
    const total = savePhrases(debrief);
    const file = saveSession(debrief);
    console.log(c.dim(`Saved to ${file}`));
    console.log(c.dim(`Phrasebook: ${total} phrases. Jake will remember this chat next time.\n`));
  } catch (err) {
    explainError(err);
    console.log(c.dim(`Chat saved without a debrief to ${saveSession(null)}\n`));
  }
  process.exit(0);
}

async function main() {
  console.log(c.bold("\nTexting with Jake from Toronto"));
  console.log(c.dim("Commands: /end = finish + debrief, /quit = leave without debrief, /phrases = your phrasebook\n"));

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.on("SIGINT", () => finish(rl, false));

  // Jake texts first.
  messages.push({
    role: "user",
    content: memory.length
      ? "<app>A new chat just started. Text them first, like you're picking up with a friend you've talked to before.</app>"
      : "<app>A new chat just started and you've never talked before. Text them first with a casual hello.</app>",
  });
  try {
    if (!(await jakeReplies())) messages.pop();
  } catch (err) {
    explainError(err);
    messages.pop();
  }

  while (true) {
    const input = (await rl.question(c.bold("You: "))).trim();
    if (!input) continue;
    if (input === "/end") return finish(rl, true);
    if (input === "/quit") return finish(rl, false);
    if (input === "/phrases") {
      showPhrasebook();
      continue;
    }
    console.log();
    messages.push({ role: "user", content: input });
    transcript.push({ who: "You", text: input });
    try {
      if (!(await jakeReplies())) {
        messages.pop();
        transcript.pop();
      }
    } catch (err) {
      explainError(err);
      messages.pop();
      transcript.pop();
    }
  }
}

main();
