# Fluency

Practice everyday English by chatting with Jake, a 29-year-old guy from Toronto. The goal is natural, casual conversation (slang, humour, reactions), not textbook or corporate English.

## The web app (main version)

`web/index.html` is a single-page app that runs as a Claude artifact, on the viewer's own Claude account. No API key or server needed.

- Talk with the mic or type. Jake's replies are read out loud (voice and speed are adjustable).
- Each message you send gets a grammar check underneath, with the corrected sentence and a short reason for each fix. It ignores normal casual speech like "gonna" or missing punctuation.
- **End chat** gives a debrief: your mistakes, more native ways to say things, and the slang Jake used.
- Jake remembers you between chats, and phrases from your debriefs collect in a phrasebook. These are stored privately per user.

The page uses these Claude artifact capabilities: `sample` (calls Claude), `tts` (voice output), `dictation` (voice input), `db` and `user` (memory and phrasebook).

Jake's personality lives in the `JAKE` prompt near the top of the script in `web/index.html`. Edit that to change how he talks.

## The terminal version

An earlier text-only version that calls the Claude API directly. It needs an Anthropic API key.

```powershell
npm install
```

Create a `.env` file with `ANTHROPIC_API_KEY=sk-ant-...`, then:

```powershell
npm run chat
```

Commands: `/end` finishes with a debrief, `/quit` leaves without one, `/phrases` shows your phrasebook. Its persona is in `src/persona.js`. Memory and transcripts are saved locally in `data/` and `sessions/`, which are not committed.
