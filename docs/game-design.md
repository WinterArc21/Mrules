# Minority Rule — complete game design

This document is the design contract for the player journey. It covers every
screen from first visit to the end of a match. It replaces the "everything on
one dashboard" approach and the always-on control-room decoration.

## 1. Design goals

1. A newcomer can play round 1 without reading a manual.
2. Each screen asks one question and offers one primary action.
3. The tension of the game (bluff, read, twist, reveal) drives the visuals.
4. The newspaper is the reward, not the wallpaper. Play screens stay clean.
   The "front page" prints only when a round resolves.

## 2. The mental model we teach

The player must hold one idea: **the smaller side wins.**

Each round is a four-beat story. Every screen names its beat:

```diagram
┌──────────┐   ┌──────────┐   ┌──────────┐   ┌──────────┐
│ 1 READ   │──▶│ 2 COMMIT │──▶│ 3 TWIST  │──▶│ 4 REVEAL │
│ the room │   │ in secret│   │ stay or  │   │ minority │
│ + wager  │   │          │   │ switch   │   │ scores   │
└──────────┘   └──────────┘   └──────────┘   └──────────┘
      beats map to server phases:
      forecast      final        switch        replay
```

We never show a beat number without its verb. "3 · TWIST" reads as a story.
"PRE-SWITCH TALLY PHASE" reads as a tax form.

## 3. Aesthetic direction

Keep the print identity. Remove the clutter. Two visual registers:

**Play register (beats 1–3).** Calm paper. One focal element per screen.
- Paper `#F4F1E8`, ink `#141210`, side A blue `#2F6FDE`, side B red `#E0442E`.
- One display face (condensed, heavy) for the question and the big numbers.
  One mono face for data. Nothing else.
- No registration marks, no colophon, no CMYK chips, no fake print time.
- Generous whitespace. The question is the headline. The action is one
  oversized button row.

**Print register (beat 4 and match end).** The round "prints".
- The resolved round slides in as a front page: masthead, headline naming the
  minority, per-seat rows, your score stamped in the corner.
- Here the newspaper props return (rules, redaction bars, EDITOR'S NOTE),
  because here they mean something: the round became public record.

**Chrome.** One slim header on every play screen: round dots (●●●○○○○○),
beat name, countdown. One slim footer: your tokens, score, HIDE/SWITCH chips
that gray out when spent. Nothing else is persistent. The match record
(ledger) lives behind one RECORD button in the header.

**Motion tells the story.** Tally bars grow from zero. The reveal counts the
sides before it declares the minority. Redactions stamp down. Each beat
change is a full-screen wipe, so players feel the game move.

## 4. Journey map

```diagram
┌─────────┐   ┌─────────┐   ┌───────┐
│ LANDING │──▶│ PRIMER  │──▶│ LOBBY │
│         │   │(30 sec, │   │       │
│         │   │skippable)   │       │
└────┬────┘   └─────────┘   └───┬───┘
     │  join by code            │ host starts
     └──────────────────────────┤
                                ▼
              round × 8  ┌────────────┐
        ┌───────────────▶│ 1 READ     │ pick A/B + wager
        │                └─────┬──────┘
        │                      ▼
        │                ┌────────────┐
        │                │ REVEAL THE │ 2-second beat:
        │                │ FORECASTS  │ all 9 flip at once
        │                └─────┬──────┘
        │                      ▼
        │                ┌────────────┐
        │                │ 2 COMMIT   │ secret side (+ HIDE)
        │                └─────┬──────┘
        │                      ▼
        │                ┌────────────┐
        │                │ 3 TWIST    │ count so far + stay/switch
        │                └─────┬──────┘
        │                      ▼
        │                ┌────────────┐
        │                │ 4 REVEAL   │ front page prints
        │                └─────┬──────┘
        │                      ▼
        │                ┌────────────┐
        └── next round ──│ BREATHER   │ standings + tip + timer
                         └─────┬──────┘
                               │ after round 8
                               ▼
                         ┌────────────┐
                         │ FINALE     │ podium + full replay
                         └────────────┘
```

The server phase machine does not change. READ = forecast, COMMIT = final,
TWIST = switch, REVEAL + BREATHER = replay, FINALE = finished.

## 5. Screens

### 5.1 Landing

- Headline: **MINORITY RULE.**
- One line under it: "9 players. 2 sides. The smaller side wins."
- Three actions: **PLAY** (create match), **JOIN** (code field), **PRACTICE**
  (bots, the current demo mode).
- Small link: "How it works · 30 seconds."
- No forms visible until the player picks JOIN.

### 5.2 Primer (first visit, skippable, replayable)

Three cards, one sentence each, with a small animation per card:

1. "Each round, everyone picks side A or side B — in secret."
2. "The side with FEWER players wins the round."
3. "Wager 0–3 tokens. Win the round and the wager pays back double as score."

Fourth card, shown once: "You also get two one-time powers: HIDE keeps your
side secret after the reveal. SWITCH flips your side at the last moment."

The primer auto-shows before a player's first match and never again.
A HELP button in the lobby replays it.

### 5.3 Lobby

- Question headline: "Waiting for the table."
- Nine seat cards in a 3×3 grid. Claimed seats show names. Open seats say
  "BOT ON START" in quiet type.
- Your seat is marked YOU. One primary action for the host: **START MATCH.**
- Share block: the join code, one COPY button.
- Footer line: "8 rounds · 10 tokens each · smaller side scores."

### 5.4 Beat 1 — READ (server: forecast)

- Kicker: "ROUND 3 · 1 OF 4 · READ THE ROOM".
- Question headline: "Which side will the crowd pick?"
- Two huge side buttons: A and B. Tap to select.
- Wager row beneath, framed as risk: "Risk 0 · 1 · 2 · 3 tokens" with
  "pays ×2 score if you land in the minority this round."
- One primary action: **LOCK IT.**
- After lock: sealed state. "Sealed. 6 of 9 in." with a progress rule.
  Nothing else on screen.
- First round only: one coach line under the question — "This is a public
  prediction. Everyone sees it in a moment."

### 5.5 Reveal beat (2 seconds, automatic)

- All nine forecasts flip over at once. The tally bar draws itself:
  "THE CROWD LEANS A · 6 : 3."
- No action. It wipes into COMMIT. This beat is what makes the forecast
  make sense to a newcomer — they see why they predicted.

### 5.6 Beat 2 — COMMIT (server: final)

- Kicker: "ROUND 3 · 2 OF 4 · COMMIT".
- Context strip at top, small: the forecast tally ("Crowd leaned A 6:3").
- Question headline: "Now pick your real side. In secret."
- Two huge side buttons. Under them one quiet toggle: **HIDE** — "Keep your
  side secret even after the reveal. One use per match." Grayed out forever
  after use.
- Primary action: **SEAL IT.** Sealed state mirrors READ.
- First round coach line: "Everyone wants the smaller side. Think about
  what the others will do with the same numbers."

### 5.7 Beat 3 — TWIST (server: switch)

- Kicker: "ROUND 3 · 3 OF 4 · THE TWIST".
- The count so far, huge, center: "A 6 : 3 B" with "counted before any
  switches" beneath.
- Projected smaller side named in its color: "Right now, B is the minority."
- Question headline: "Stay, or switch?"
- Two buttons: **STAY** and **SWITCH** ("flips your side · one use").
  SWITCH is disabled with "SPENT" after use.
- Primary action: **LOCK IT.**
- Shortest timer of the round. The screen should feel like held breath:
  nothing else on it.

### 5.8 Beat 4 — REVEAL (server: replay)

The front page prints (slide-in with a soft thump):

- Masthead: MINORITY RULE — THE ROUND 3 EDITION.
- Headline names the winner side in its color: "B TAKES IT, 4 TO 5."
- Your result stamped top-right like a price sticker: "+4 SCORE" or "+0".
- Nine seat rows: name · side letter (or a black redaction bar for HIDE) ·
  wager · score gain · SWITCH/HIDE stamps where used.
- EDITOR'S NOTE box: "Majority is not a requirement. Control is."
- One action: **CONTINUE** (or it auto-advances with the phase timer).

### 5.9 Breather (between rounds, same replay phase)

- Standings table, your row marked.
- Big timer: "ROUND 4 IN 0:10."
- One rotating tip, plain language: "Everyone saw that tally. Expect
  switches." / "A zero wager is free information for the table." /
  "Two seats have not used SWITCH yet."
- RECORD button opens the match record drawer (the full ledger).

### 5.10 Final round marker

Round 8's READ screen carries a black banner: "FINAL ROUND — last chance to
spend what you saved." No other change; the ritual is the same.

### 5.11 Finale (server: finished)

1. Podium first: winner huge, second and third smaller. Confetti is one
   burst of paper scraps, then still.
2. Then the full record unlocks: every round, every side, HIDE redactions
   lifted. Headline: "THE RECORD IS COMPLETE."
3. Actions: **PLAY AGAIN** (new match, same table) · **EXIT.**

## 6. Language guide

Plain words on screens. Rules jargon only in docs.

| Old on-screen term        | New on-screen term                   |
| ------------------------- | ------------------------------------ |
| Forecast phase            | Read the room                        |
| Final vote lock phase     | Commit                               |
| Pre-Switch tally          | The count so far                     |
| Switch phase              | The twist                            |
| Resolution / replay       | The reveal                           |
| Behavioral ledger         | Match record                         |
| Seat manifest             | The table                            |
| Scarcity keys / routes    | (delete — never say these)           |
| Wager                     | Risk (verb on buttons: "Risk 2")     |

Rule of thumb: if a sentence would sound odd said aloud at a card table,
rewrite it.

## 7. Edge states

- **Reconnect.** Rejoining restores the current beat screen with your sealed
  choices. A quiet banner: "Reconnected. Round 3, the twist."
- **Timeout without action.** The server closes the phase. The screen shows
  "Time. The desk chose for you: no change." Never punish silently.
- **Disconnected seat.** Other players see the seat dim with "RECONNECTING"
  — a bot does not take an occupied seat.
- **Spectating after elimination.** There is no elimination in this game;
  all nine play all eight rounds. No screen needed.

## 8. Implementation notes

- No server, protocol, or engine changes. All beats map to existing phases.
- The wager stays in the forecast submission (current protocol). The READ
  screen owns it; COMMIT shows it as "carried" only in the sealed summary.
- The reveal beat (5.5) is client-side theater on entry to the final phase.
- Coach lines render only when `resolvedHistory.length === 0` and hide after
  the first match on this device (localStorage flag).
- Screens already exist as components; this design changes their content,
  copy, and chrome, and adds Landing, Primer, Reveal beat, and Breather
  states.
