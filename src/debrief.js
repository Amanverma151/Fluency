import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { MODEL, FALLBACK } from "./config.js";

const DebriefSchema = z.object({
  mistakes: z
    .array(
      z.object({
        you_said: z.string().describe("The learner's exact words (just the relevant part)."),
        correct: z.string().describe("The corrected version, phrased casually like a native would text it."),
        why: z.string().describe("One short, plain-English sentence explaining the fix."),
      }),
    )
    .describe("Real grammar or word-choice errors, most important first. At most 5. Empty if none."),
  sound_more_native: z
    .array(
      z.object({
        you_said: z.string().describe("Something the learner said that was correct but sounded textbook or stiff."),
        native: z.string().describe("How a native speaker would more naturally say it in casual conversation."),
      }),
    )
    .describe("At most 4. Empty if nothing stood out."),
  slang_from_jake: z
    .array(
      z.object({
        phrase: z.string(),
        meaning: z.string().describe("Short, plain explanation."),
        example: z.string().describe("A new everyday example sentence, not copied from the chat."),
      }),
    )
    .describe("Slang, idioms or casual expressions Jake used that a learner might not know. At most 6."),
  nice_work: z.string().describe("One or two sentences on something the learner did well, specific to this chat."),
  memory: z
    .array(z.string())
    .describe(
      "Jake's updated memory of the learner: the existing notes plus anything new worth remembering (name, job, plans, interests, upcoming events, running jokes). Short notes, at most 30, newest facts replacing outdated ones.",
    ),
});

const COACH = `You review a casual text conversation between an English learner and Jake, a native speaker from Toronto. The learner's goal is to sound natural and confident in everyday conversation with native speakers, not formal or corporate.

Guidelines:
- Ignore things that are normal in casual texting: missing capital letters, missing final periods, "u", "gonna", "kinda", sentence fragments.
- Separate real errors (wrong tense, wrong preposition, wrong word, broken grammar) from things that are fine in casual speech. Natives say "me and my friend went" or "there's two options" all the time; don't flag that kind of thing.
- In "correct" and "native", write how a native would actually say it to a friend, not textbook English.
- Keep explanations short and friendly. No jargon like "present perfect continuous" unless it really helps.
- Only use what's in the transcript. If the learner wrote very little, return short lists.`;

export async function runDebrief(client, transcript, memory) {
  const chat = transcript.map((t) => `${t.who}: ${t.text}`).join("\n");
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "medium", format: betaZodOutputFormat(DebriefSchema) },
    ...FALLBACK,
    system: COACH,
    messages: [
      {
        role: "user",
        content: `Existing memory notes about the learner:\n${memory.length ? memory.map((m) => `- ${m}`).join("\n") : "(none yet)"}\n\n<transcript>\n${chat}\n</transcript>`,
      },
    ],
  });
  if (response.stop_reason === "refusal" || !response.parsed_output) {
    throw new Error(`The debrief couldn't be generated (stop reason: ${response.stop_reason}).`);
  }
  return response.parsed_output;
}

export function debriefToMarkdown(d, date) {
  const lines = [`# Chat with Jake, ${date}`, ""];
  lines.push("## Fix these", "");
  if (!d.mistakes.length) lines.push("No real mistakes this time. Nice.", "");
  for (const m of d.mistakes) lines.push(`- **You said:** ${m.you_said}`, `  **Better:** ${m.correct}`, `  ${m.why}`, "");
  if (d.sound_more_native.length) {
    lines.push("## Sound more native", "");
    for (const n of d.sound_more_native) lines.push(`- **You said:** ${n.you_said}`, `  **A native might say:** ${n.native}`, "");
  }
  if (d.slang_from_jake.length) {
    lines.push("## Slang and expressions from Jake", "");
    for (const s of d.slang_from_jake) lines.push(`- **${s.phrase}**: ${s.meaning}`, `  _e.g. ${s.example}_`, "");
  }
  lines.push("## Nice work", "", d.nice_work, "");
  return lines.join("\n");
}
