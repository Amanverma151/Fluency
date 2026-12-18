export const MODEL = "claude-opus-5-5";

// If the model declines a request, the API retries it on a fallback model
// inside the same call, instead of the chat just stopping.
export const FALLBACK = {
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default",
};

// Low effort keeps Jake's replies quick, like real texting.
export const CHAT_EFFORT = "low";
