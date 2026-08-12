# Minority Rule rules contract

This document is the WU-0 behavior contract. It defines the match constants,
round order, scoring, and information visibility. A client must not infer
hidden state from a server response. The server is the authority for legal
actions, resolution, and replay data.

## Match constants

- A match has **9 seats**.
- A match has **8 rounds**.
- Each seat starts with **10 tokens**.
- Every seat is occupied by a real session or a bot before a round starts.
- The two sides are **A** and **B**.

Nine seats keep the final A/B count from tying. A match therefore always has
one minority side after the final choices and Switch actions are applied.

## Round order

Each round has these phases. Phase changes are server-controlled.

1. **Forecast.** Each seat submits a forecast of A or B. Forecasts stay
   private until all seats have submitted or the server closes the phase. The
   server then reveals all forecasts together. No seat can see a partial
   forecast reveal.
2. **Final choice.** Each seat submits a secret final side, a wager, and an
   optional Hide action. The final side is A or B. A wager is an integer from
   0 through 3 and cannot exceed that seat's available tokens. Hide is a
   one-use-per-match action.
3. **Pre-Switch tally.** After the final choices are closed, the server
   computes the aggregate A/B tally from the submitted final sides, before any
   Switch action. A seat that used Hide this round is **not counted** in the
   pre-Switch tally; the tally can therefore sum to fewer than nine. This is
   the only tally shown before resolution. It contains counts only; it does
   not reveal a seat's final side or wager. There is no live post-Switch
   tally.
4. **Switch.** Each seat may secretly use Switch at most once in the match.
   Switch changes that seat's final side to the other side. All Switch
   decisions are collected secretly and applied simultaneously. A seat cannot
   change its wager, Hide decision, or forecast during this phase.
5. **Resolution.** The server applies all Switch actions, determines the
   effective final side for every seat, identifies the minority side, spends
   every wager, and awards score. Resolution is post-Switch; the pre-Switch
   tally is not recomputed or relabeled.

The server must reject an invalid side, a non-integer wager, a wager outside
0–3, a wager above the available token balance, a second Switch, or a second
Hide. A wager of zero is legal and spends zero tokens.

## Scoring and tokens

- Every seat spends its full submitted wager, whether its side is the minority
  or the majority.
- A seat on the minority side gains **2 × its wager** score.
- A seat on the majority side gains no score from that round.
- The token balance decreases by the wager. Score and tokens are separate
  values.
- Ranking is descending by score, then descending by remaining tokens. Equal
  values remain tied; no third ranking rule is implied here.

## Information visibility

### During an active final phase

Final sides and wagers are secret. A seat must not receive another seat's
final side, wager, current final-phase token result, or an inferred identity
for those values. Hide usage and Switch usage are also secret until the round
resolves. A seat can see its own private inputs and the legal information
needed to choose its next action.

The pre-Switch tally is the only aggregate exception. It is A/B counts from
the final sides before Switch, and it does not expose seat identities or
wagers. It is not a post-Switch result.

### After round resolution

The resolved round view makes these values public for every seat:

- wager;
- score gained;
- token balance;
- forecast;
- whether Switch was used;
- whether Hide was used; and
- effective final side, unless Hide redacts it.

Hide has two effects: it removes the seat from the pre-Switch tally for that
round, and it redacts **the effective final side** for that seat after
resolution. It does not hide the wager, score gain, token balance, forecast,
Switch usage, Hide usage, or any other resolved value. The redacted side remains unavailable in normal
round replay until the match finishes. When the match finishes, a full replay
may reveal every previously hidden effective final side.

## Bots and sessions

- A bot receives the same phase-specific legal view as a real seat. It may not
  read server state, another seat's secret action, a hidden effective side, or
  any value that the corresponding real seat could not see.
- Bot actions use the same validation as real actions: A/B final side, wager
  0–3 within the available token balance, and at most one Hide and one Switch
  per match.
- Real sessions can reconnect to their existing seat. Reconnect restores the
  session's legal view and pending action without creating a duplicate seat or
  action.
- Bots fill unclaimed empty seats so a match can start with nine seats. A
  temporary disconnect from an occupied real seat is not an unclaimed seat;
  reconnect must remain possible.
