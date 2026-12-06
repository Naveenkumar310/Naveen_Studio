# Voices for KAIRO, ATLAS and LYRA: plan

Proposed 6 Dec 2026; **built the same day** (steps 1–4 and 6) after the owner said "start building, use your recommendations": V1 English only until you hear Jaya, V2 A "Ask anyone", V3 the small model, V4 off by default, V5 yes. Tamil (step 5) waits for V1.

What changed while building: the model is downloaded or removed only from the Mac itself (like restoring a backup); the name that reads a Studio Agent answer is chosen by the voice service, so the answer itself stays only text and sources; saved sound is deleted after 7 days (workspaces are hidden, not deleted, so there is no separate clean-up for them); the Windows and Linux parts of the speech engine were not removed.
Mock-up: `docs/concepts/assistants.html`.

## 1. What you get

- **Home:** a play button on the morning briefing. KAIRO reads it to you in Emma's voice.
- **Studio Agent:** every answer can be read aloud by the name it belongs to (KAIRO, ATLAS or LYRA).
- **Settings → Voices:**
  - the voice and speed for each name;
  - download or remove the voice model;
  - voices on or off;
  - "Read the briefing when I open Studio" (off by default).
- **Mac and phone:** the Mac makes the sound, and the phone only plays it. So it works on the phone too, through Tailscale (decision D6).
- **Private:** nothing you hear is sent anywhere. The only download is the voice model, and only after your yes.
- **Faces:** the round waveform faces from the mock-up, in one blue. They move with the real sound.

## 2. Decided and open

**Decided (6 Dec):**

| Name | Job | Voice |
| --- | --- | --- |
| **KAIRO** | Intelligence & Strategy: planning, memory, decisions, daily briefing | Kokoro Emma (British, female) |
| **ATLAS** | Engineering & Execution: development, Git, agents, automation | Kokoro Fenrir (American, male) |
| **LYRA** | Creativity & Growth: design, research, inspiration, learning | Kokoro George (British, male), speed 1.05 |

- Only the best **free** voices: Kokoro-82M (Apache 2.0, free in a product).
- No Mac built-in voices. ElevenLabs is dropped (its free plan can't be used in an app).

**Open (your call):**

| # | Question | My recommendation |
| --- | --- | --- |
| V1 | Tamil: is the free voice Jaya (Indic Parler-TTS) good enough? Or use Azure's free tier, or wait? | Listen to Jaya first. Until then, the voices speak English only. |
| V2 | How you ask: A "Ask anyone" (the right name answers) or B "Pick a name"? | **A**: you never sort your questions yourself. |
| V3 | Model size: small (92 MB download, 322 MB memory) or full (325 MB download, about 0.9 GB memory)? | **Small**, because this Mac has 8 GB. Listen to both samples (section 7) before choosing. |
| V4 | Read the briefing aloud by itself when you open Studio? | Off by default, with a switch in Settings. |
| V5 | Memory rule "one model at a time": may the voice model be loaded while the local AI model is loaded? | Yes for the small model only (322 MB). The full model waits until the AI model is unloaded. |

## 3. How it works

**Naveen Studio's background service makes the sound, not the browser.** [Observed, measured on this Mac on 6 Dec]

- **Why not in the browser, like the mock-up:**
  - The app's browser security rules (Phase 9) allow only Naveen Studio's own code and connections. Running Kokoro in the page would need those rules loosened.
  - Every browser and the phone would also download the model, up to 330 MB each.
- **The service is fast enough** (Node, processor only, measured on this Mac):

| Model | Memory | Speed | Load after first download | First short sentence |
| --- | --- | --- | --- | --- |
| Small (q8) | 322 MB | 1.9× faster than speaking | 0.6 s | 1.1 s |
| Full (fp32) | 713–890 MB | 3.5× faster than speaking | 0.9 s | 0.7 s |

**What happens when you press play:**

1. The app sends the text and the name (for example, KAIRO and the briefing) to Naveen Studio on the Mac.
2. The service splits the text into sentences and makes them one at a time, in order.
3. Each sentence is saved as a short sound file in `system/voice-cache/<workspace>/`. A line you heard before plays at once.
4. The page plays sentence 1 while sentence 2 is being made, so the speech has no gaps.
5. Stop ends the sound at once and cancels the sentences that are still waiting.

**Memory and battery** (the same rules as the local AI, `server/intelligence.js`):

- The model loads only when something must be spoken. It is let go 2 minutes after the last sentence.
- When memory is critically low it does not load, and the page says why. On battery below 20%, nothing is read by itself; play still works.

**The voice model:**

- It is downloaded only after you press "Download voices" in Settings. The size is shown first.
- It comes from Hugging Face (`onnx-community/Kokoro-82M-v1.0-ONNX`), pinned to one version and checked against a checksum.
- It is stored in `system/models/kokoro/`, which is never committed. Settings has a button to remove it.

**Packages:**

- `kokoro-js` 1.2.1 adds about 400 MB of packages to the project folder (not to the repository).
- 209 MB of that is the speech engine for Mac, Windows and Linux. The Windows and Linux parts can be removed after install.

**Who speaks (if you choose A):** what an answer is about decides the name.

| Topic | Name |
| --- | --- |
| Tasks, reminders, memory, decisions, the briefing | KAIRO |
| Projects, Git, builds, Claude Code and Codex sessions, automations, servers | ATLAS |
| Library, documents, Skills, design, research, learning | LYRA |

It uses the kinds of sources the answer already lists. When it is unclear, KAIRO answers.

**Rules that don't change:**

- Speech says exactly the words on the screen, never hidden words.
- A spoken "yes" never approves anything. Pulls, folder changes and anything that leaves the Mac still need a tap.
- The event log records only that something was spoken: who, how many characters, how long it took. It never records the words.
- Saved sound files are deleted after 7 days, and when their workspace is deleted.
- The page security rules stay as they are. Sound comes from Naveen Studio itself, so no rule needs loosening.

## 4. Build steps

Each step is small and is tested before the next one starts.

1. **The voice module** (`server/voice.js`):
   - load and let go, one sentence at a time, the saved sound files, the memory check, a health check;
   - routes: `GET /api/voice` (status), `POST /api/voice/model` (download after your yes), `DELETE /api/voice/model`, `POST /api/w/:w/voice/say` (`{ who, text }` → list of sentences), `GET /api/w/:w/voice/:id.wav`;
   - unit tests use a fake voice engine, so tests need no model.
2. **Settings → Voices:** the three names with their faces; voice and speed for each; download and remove the model; on or off; the switch from V4.
3. **Home:** KAIRO's face and a play button beside the briefing. Stop, and the waveform follows the sound.
4. **Studio Agent:** a play button on each answer, spoken by the right name (V2).
5. **Tamil:** only after your answer to V1.
6. **Docs and checks:**
   - update `ARCHITECTURE.md`, `INTEGRATIONS.md`, `DATA_MODEL.md`, `ROADMAP.md`, `CHANGELOG.md` and `PROGRESS.md`;
   - add Kokoro's licence credit to Settings and to the repository;
   - measure everything in section 5 on this Mac.

Rough size: steps 1–4 take about one to one and a half weeks. [Guess]

**Where it fits:** a new "Phase 6a: speaking", before the listening part of Phase 6 (KAIRO's microphone). Listening and Tamil recognition stay in Phase 6.

## 5. Accept when (measured on this Mac)

- **First sound:** within 2.5 s of pressing play when the model is not loaded. The first sentence must be under 2 s after the model has loaded.
- **No gaps:** no pause over 0.5 s between sentences of one answer.
- **Stop:** silent within 0.2 s. Only one voice speaks at a time.
- **Memory:** while speaking, at most 400 MB extra (small model) or 950 MB (full model). Back near normal 2 minutes and 10 seconds after the last sentence.
- **Low memory:** it does not load, and says why.
- **Offline:** after the download, voices work with the internet off. The only outside connection ever made is the download you approved.
- **Security rules:** the page security rules test still passes, unchanged.
- **Tests:** all existing unit and browser tests pass, plus new ones for the module, the routes, Stop and Settings. The size budgets still pass; the voice engine runs on the Mac, so the page grows only by the buttons.
- **Phone:** plays through Tailscale on the phone, started by a tap.

## 6. Risks

- **Male voices are weaker.** Kokoro grades its best male voices C+, while Emma is B- and its best female voice is A. Fenrir and George may sound less natural than Emma.
- **Indian names.** Kokoro reads English like an American or British speaker. Tamil names (and some project names) may come out wrong. A small "say it like this" list in Settings can fix them later. [Inference]
- **Memory on 8 GB.** The local AI model and the full voice model together are about 2.5 GB. That is why V3 and V5 recommend the small model. [Inference]
- **No Tamil yet.** It waits for V1.
- **Install size.** About 400 MB more in the project folder.

## 7. Listen before you choose V3

The same line in Emma's voice, made by the service on this Mac with each model: `sample-q8.wav` (small) and `sample-fp32.wav` (full). They are temporary files on this Mac; their location was given in the chat, not here, because this repository is public.

## Not in this plan

- Listening, the microphone and a wake word: Phase 6 (KAIRO).
- Cloud voices.
- Reading anything aloud without a tap, except the V4 switch if you turn it on.
