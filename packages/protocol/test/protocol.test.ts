import assert from "node:assert/strict";
import test from "node:test";

import {
  CreateSessionRequestSchema,
  CreateSessionResponseSchema,
  FinalSubmitCommandSchema,
  ForecastSubmitCommandSchema,
  HttpErrorResponseSchema,
  JoinSessionRequestSchema,
  LobbyStartCommandSchema,
  PublicGameProjectionSchema,
  ResolvedRoundHistorySchema,
  SessionSnapshotSchema,
  SwitchSubmitCommandSchema,
  WsClientFrameSchema,
  WsErrorFrameSchema,
  WsHelloFrameSchema,
  WsServerFrameSchema,
} from "../src/index.js";

const self = {
  playerId: "player-1",
  score: 0,
  tokens: 10,
  abilities: {
    hide: { status: "available" as const },
    switch: { status: "available" as const },
  },
  pending: {
    forecast: null,
    final: null,
    switch: null,
  },
};

const publicProjection = {
  players: [
    { playerId: "player-1", displayName: "Ada" },
    { playerId: "player-2", displayName: "Grace" },
  ],
  currentRound: null,
  resolvedHistory: [],
};

const snapshot = {
  sessionId: "session-1",
  revision: 0,
  phase: { phaseId: "phase-lobby", kind: "lobby" as const },
  public: publicProjection,
  self,
};

test("accepts versioned create and join HTTP contracts", () => {
  assert.deepEqual(
    CreateSessionRequestSchema.parse({ version: 1, displayName: "Ada" }),
    { version: 1, displayName: "Ada" },
  );
  assert.deepEqual(
    JoinSessionRequestSchema.parse({
      version: 1,
      sessionId: "session-1",
      displayName: "Grace",
    }),
    { version: 1, sessionId: "session-1", displayName: "Grace" },
  );

  const response = CreateSessionResponseSchema.parse({
    version: 1,
    credentials: {
      sessionId: "session-1",
      playerId: "player-1",
      token: "secret-token",
    },
    snapshot,
  });

  assert.equal(response.credentials.playerId, response.snapshot.self.playerId);
  assert.equal(response.credentials.sessionId, response.snapshot.sessionId);
});

test("rejects wrong versions, unknown fields, and invalid HTTP identity", () => {
  assert.equal(
    CreateSessionRequestSchema.safeParse({ version: 2, displayName: "Ada" }).success,
    false,
  );
  assert.equal(
    CreateSessionRequestSchema.safeParse({
      version: 1,
      displayName: "Ada",
      token: "must-not-be-here",
    }).success,
    false,
  );

  assert.equal(
    CreateSessionResponseSchema.safeParse({
      version: 1,
      credentials: {
        sessionId: "session-2",
        playerId: "player-1",
        token: "secret-token",
      },
      snapshot,
    }).success,
    false,
  );
});

test("requires the WebSocket hello token in the body", () => {
  const hello = { version: 1 as const, type: "hello" as const, body: { token: "secret-token" } };

  assert.deepEqual(WsHelloFrameSchema.parse(hello), hello);
  assert.deepEqual(WsClientFrameSchema.parse(hello), hello);
  assert.equal(
    WsHelloFrameSchema.safeParse({
      version: 1,
      type: "hello",
      token: "secret-token",
    }).success,
    false,
  );
  assert.equal(
    WsHelloFrameSchema.safeParse({
      version: 1,
      type: "hello",
      body: { token: "secret-token", playerId: "player-1" },
    }).success,
    false,
  );
});

test("accepts command envelopes and rejects a payload from another command", () => {
  const lobbyCommand = {
    version: 1 as const,
    type: "command" as const,
    commandId: "command-lobby",
    phaseId: "phase-lobby",
    name: "lobby.start" as const,
    payload: {},
  };
  const forecastCommand = {
    version: 1 as const,
    type: "command" as const,
    commandId: "command-forecast",
    phaseId: "phase-forecast",
    name: "forecast.submit" as const,
    payload: { side: "yes" as const, wager: 2 },
  };
  const finalCommand = {
    version: 1 as const,
    type: "command" as const,
    commandId: "command-1",
    phaseId: "phase-final",
    name: "final.submit" as const,
    payload: { side: "no" as const, useHide: true },
  };
  const switchCommand = {
    version: 1 as const,
    type: "command" as const,
    commandId: "command-switch",
    phaseId: "phase-switch",
    name: "switch.submit" as const,
    payload: { useSwitch: false },
  };

  assert.deepEqual(LobbyStartCommandSchema.parse(lobbyCommand), lobbyCommand);
  assert.deepEqual(ForecastSubmitCommandSchema.parse(forecastCommand), forecastCommand);
  assert.deepEqual(FinalSubmitCommandSchema.parse(finalCommand), finalCommand);
  assert.deepEqual(SwitchSubmitCommandSchema.parse(switchCommand), switchCommand);
  assert.deepEqual(WsClientFrameSchema.parse(lobbyCommand), lobbyCommand);
  assert.deepEqual(WsClientFrameSchema.parse(forecastCommand), forecastCommand);
  assert.deepEqual(WsClientFrameSchema.parse(finalCommand), finalCommand);
  assert.deepEqual(WsClientFrameSchema.parse(switchCommand), switchCommand);

  assert.equal(
    FinalSubmitCommandSchema.safeParse({
      ...finalCommand,
      payload: { side: "no", wager: 2 },
    }).success,
    false,
  );
  assert.equal(
    FinalSubmitCommandSchema.safeParse({ ...finalCommand, phaseId: "" }).success,
    false,
  );
});

test("public projection rejects private pending values while self projection carries only own values", () => {
  const publicWithOpponentSecret = {
    ...publicProjection,
    players: [
      {
        ...publicProjection.players[0],
        pending: { final: { side: "yes", useHide: true } },
      },
      publicProjection.players[1],
    ],
  };

  assert.equal(PublicGameProjectionSchema.safeParse(publicWithOpponentSecret).success, false);
  assert.equal(
    PublicGameProjectionSchema.safeParse({
      ...publicProjection,
      vote: "yes",
      wager: 4,
      hide: true,
      switch: { useSwitch: true },
    }).success,
    false,
  );
  assert.equal(
    SessionSnapshotSchema.safeParse({
      ...snapshot,
      public: {
        ...publicProjection,
        currentRound: {
          round: 1,
          submissionCounts: {
            forecast: { submitted: 1, eligible: 2 },
            final: { submitted: 0, eligible: 2 },
            switch: { submitted: 0, eligible: 2 },
          },
          opponentWager: 4,
        },
      },
    }).success,
    false,
  );

  const ownPending = {
    ...self,
    pending: {
      forecast: { side: "yes" as const, wager: 3 },
      final: { side: "no" as const, useHide: true },
      switch: { useSwitch: false },
    },
  };
  assert.equal(
    SessionSnapshotSchema.safeParse({ ...snapshot, self: ownPending }).success,
    true,
  );
});

test("enforces Hide privacy during replay and reveals the side after replay", () => {
  const inProgressHidden = {
    round: 1,
    phaseId: "phase-replay",
    replayStatus: "in-progress" as const,
    results: [
      {
        playerId: "player-1",
        forecast: { side: "yes" as const, wager: 2 },
        scoreGain: 4,
        tokens: 8,
        abilities: {
          hide: { status: "exhausted" as const, used: true },
          switch: { status: "available" as const, used: false },
        },
        effectiveSide: "hidden" as const,
      },
    ],
  };
  assert.equal(ResolvedRoundHistorySchema.safeParse(inProgressHidden).success, true);
  const hiddenResult = inProgressHidden.results[0];
  assert.ok(hiddenResult);

  assert.equal(
    ResolvedRoundHistorySchema.safeParse({
      ...inProgressHidden,
      results: [
        {
          ...hiddenResult,
          abilities: {
            ...hiddenResult.abilities,
            hide: { status: "available", used: false },
          },
        },
      ],
    }).success,
    false,
  );
  assert.equal(
    ResolvedRoundHistorySchema.safeParse({
      ...inProgressHidden,
      replayStatus: "finished",
      results: [{ ...hiddenResult, effectiveSide: "yes" }],
    }).success,
    true,
  );
  assert.equal(
    ResolvedRoundHistorySchema.safeParse({
      ...inProgressHidden,
      replayStatus: "finished",
    }).success,
    false,
  );
});

test("uses structured safe state and error frames", () => {
  const stateFrame = { version: 1 as const, type: "state" as const, body: snapshot };
  const errorFrame = {
    version: 1 as const,
    type: "error" as const,
    body: {
      code: "phase_mismatch" as const,
      message: "The phase changed. Refresh state.",
      commandId: "command-1",
      phaseId: "phase-final",
    },
  };

  assert.deepEqual(WsServerFrameSchema.parse(stateFrame), stateFrame);
  assert.deepEqual(WsErrorFrameSchema.parse(errorFrame), errorFrame);
  assert.deepEqual(
    HttpErrorResponseSchema.parse({ version: 1, error: errorFrame.body }),
    { version: 1, error: errorFrame.body },
  );
  assert.equal(
    WsErrorFrameSchema.safeParse({
      ...errorFrame,
      body: { ...errorFrame.body, details: { token: "secret-token" } },
    }).success,
    false,
  );
});
