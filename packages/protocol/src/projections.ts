import { z } from "zod";

import {
  AbilityStatusSchema,
  DisplayNameSchema,
  EffectiveSideSchema,
  IntegerSchema,
  NonNegativeIntegerSchema,
  PhaseIdSchema,
  PhaseKindSchema,
  PlayerIdSchema,
  ReplayStatusSchema,
  SessionIdSchema,
  SideSchema,
} from "./common.js";

const strictObject = z.object;

export const ForecastSubmissionSchema = strictObject({
  side: SideSchema,
  wager: NonNegativeIntegerSchema,
}).strict();
export type ForecastSubmission = z.infer<typeof ForecastSubmissionSchema>;

export const FinalSubmissionSchema = strictObject({
  side: SideSchema,
  useHide: z.boolean(),
}).strict();
export type FinalSubmission = z.infer<typeof FinalSubmissionSchema>;

export const SwitchSubmissionSchema = strictObject({
  useSwitch: z.boolean(),
}).strict();
export type SwitchSubmission = z.infer<typeof SwitchSubmissionSchema>;

const AbilityStatusProjectionSchema = strictObject({
  status: AbilityStatusSchema,
}).strict();

export const ViewerAbilitiesSchema = strictObject({
  hide: AbilityStatusProjectionSchema,
  switch: AbilityStatusProjectionSchema,
}).strict();
export type ViewerAbilities = z.infer<typeof ViewerAbilitiesSchema>;

export const ViewerPendingSchema = strictObject({
  forecast: ForecastSubmissionSchema.nullable(),
  final: FinalSubmissionSchema.nullable(),
  switch: SwitchSubmissionSchema.nullable(),
}).strict();
export type ViewerPending = z.infer<typeof ViewerPendingSchema>;

/** Private data for the authenticated viewer only. It never contains another player. */
export const ViewerSelfProjectionSchema = strictObject({
  playerId: PlayerIdSchema,
  score: IntegerSchema,
  tokens: NonNegativeIntegerSchema,
  abilities: ViewerAbilitiesSchema,
  pending: ViewerPendingSchema,
}).strict();
export type ViewerSelfProjection = z.infer<typeof ViewerSelfProjectionSchema>;

/** Public player data intentionally contains identity only. */
export const PublicPlayerProjectionSchema = strictObject({
  playerId: PlayerIdSchema,
  displayName: DisplayNameSchema,
  /** Forecasts become public only after the forecast phase closes. */
  forecast: SideSchema.optional(),
}).strict();
export type PublicPlayerProjection = z.infer<typeof PublicPlayerProjectionSchema>;

/** A public ranking entry. The server owns the ordering and rank values. */
export const StandingProjectionSchema = strictObject({
  rank: z.number().finite().int().positive(),
  playerId: PlayerIdSchema,
  seat: z.number().finite().int().positive(),
  score: IntegerSchema,
  tokens: NonNegativeIntegerSchema,
}).strict();
export type StandingProjection = z.infer<typeof StandingProjectionSchema>;

const SubmissionCountSchema = strictObject({
  submitted: NonNegativeIntegerSchema,
  eligible: NonNegativeIntegerSchema,
})
  .strict()
  .superRefine((value, context) => {
    if (value.submitted > value.eligible) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["submitted"],
        message: "submitted cannot exceed eligible",
      });
    }
  });

export const CurrentRoundProjectionSchema = strictObject({
  round: z.number().finite().int().positive(),
  submissionCounts: strictObject({
    forecast: SubmissionCountSchema,
    final: SubmissionCountSchema,
    switch: SubmissionCountSchema,
  }).strict(),
  /** The pre-Switch final tally is public during the Switch phase. */
  finalTally: strictObject({
    A: NonNegativeIntegerSchema,
    B: NonNegativeIntegerSchema,
  }).strict().optional(),
}).strict();
export type CurrentRoundProjection = z.infer<typeof CurrentRoundProjectionSchema>;

export const ResolvedAbilityProjectionSchema = strictObject({
  status: AbilityStatusSchema,
  used: z.boolean(),
}).strict();
export type ResolvedAbilityProjection = z.infer<typeof ResolvedAbilityProjectionSchema>;

export const ResolvedAbilitiesSchema = strictObject({
  hide: ResolvedAbilityProjectionSchema,
  switch: ResolvedAbilityProjectionSchema,
}).strict();
export type ResolvedAbilities = z.infer<typeof ResolvedAbilitiesSchema>;

export const ResolvedPlayerResultSchema = strictObject({
  playerId: PlayerIdSchema,
  forecast: ForecastSubmissionSchema,
  scoreGain: IntegerSchema,
  /** Token balance after this round is resolved. */
  tokens: NonNegativeIntegerSchema,
  abilities: ResolvedAbilitiesSchema,
  effectiveSide: EffectiveSideSchema,
}).strict();
export type ResolvedPlayerResult = z.infer<typeof ResolvedPlayerResultSchema>;

export const ResolvedRoundHistorySchema = strictObject({
  round: z.number().finite().int().positive(),
  phaseId: PhaseIdSchema,
  replayStatus: ReplayStatusSchema,
  results: z.array(ResolvedPlayerResultSchema),
})
  .strict()
  .superRefine((value, context) => {
    const seenPlayerIds = new Set<string>();

    value.results.forEach((result, index) => {
      if (seenPlayerIds.has(result.playerId)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["results", index, "playerId"],
          message: "a resolved round cannot contain duplicate players",
        });
      }
      seenPlayerIds.add(result.playerId);

      const hiddenDuringReplay =
        value.replayStatus === "in-progress" && result.abilities.hide.used;
      const isHidden = result.effectiveSide === "hidden";

      if (isHidden !== hiddenDuringReplay) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["results", index, "effectiveSide"],
          message:
            "effectiveSide is hidden exactly while a used Hide ability is in an in-progress replay",
        });
      }
    });
  });
export type ResolvedRoundHistory = z.infer<typeof ResolvedRoundHistorySchema>;

/** Public data has no pending per-player submission or ability-choice fields. */
export const PublicGameProjectionSchema = strictObject({
  players: z.array(PublicPlayerProjectionSchema),
  currentRound: CurrentRoundProjectionSchema.nullable(),
  resolvedHistory: z.array(ResolvedRoundHistorySchema),
  /** Present during an active match. */
  standings: z.array(StandingProjectionSchema).optional(),
  /** Present only when the match is finished. */
  finalRankings: z.array(StandingProjectionSchema).optional(),
})
  .strict()
  .superRefine((value, context) => {
    const seenPlayerIds = new Set<string>();

    value.players.forEach((player, index) => {
      if (seenPlayerIds.has(player.playerId)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["players", index, "playerId"],
          message: "public players must have unique player IDs",
        });
      }
      seenPlayerIds.add(player.playerId);
    });

    for (const [field, rankings] of [
      ["standings", value.standings],
      ["finalRankings", value.finalRankings],
    ] as const) {
      if (rankings === undefined) {
        continue;
      }

      const rankingPlayerIds = new Set<string>();
      rankings.forEach((standing, index) => {
        if (rankingPlayerIds.has(standing.playerId)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field, index, "playerId"],
            message: "rankings must contain unique players",
          });
        }
        rankingPlayerIds.add(standing.playerId);

        if (standing.rank !== index + 1) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field, index, "rank"],
            message: "rankings must contain consecutive ranks starting at one",
          });
        }

        const previous = rankings[index - 1];
        if (previous !== undefined && (
          previous.score < standing.score ||
          (previous.score === standing.score && previous.tokens < standing.tokens)
        )) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field, index],
            message: "rankings must be sorted by score, then tokens",
          });
        }
      });
    }
  });
export type PublicGameProjection = z.infer<typeof PublicGameProjectionSchema>;

export const PublicProjectionSchema = PublicGameProjectionSchema;
export type PublicProjection = PublicGameProjection;

export const PhaseSchema = strictObject({
  phaseId: PhaseIdSchema,
  kind: PhaseKindSchema,
  /** Epoch milliseconds when the server closes this phase, if it is timed. */
  deadline: NonNegativeIntegerSchema.optional(),
  /** Full duration of this phase in milliseconds, if it is timed. */
  durationMs: NonNegativeIntegerSchema.optional(),
}).strict();
export type Phase = z.infer<typeof PhaseSchema>;

/** Safe state sent to one authenticated viewer over HTTP or WebSocket. */
export const SafeStateSchema = strictObject({
  sessionId: SessionIdSchema,
  revision: NonNegativeIntegerSchema,
  phase: PhaseSchema,
  public: PublicGameProjectionSchema,
  self: ViewerSelfProjectionSchema,
})
  .strict()
  .superRefine((value, context) => {
    const matchingPlayers = value.public.players.filter(
      (player) => player.playerId === value.self.playerId,
    );

    if (matchingPlayers.length !== 1) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["self", "playerId"],
        message: "self.playerId must identify exactly one public player",
      });
    }

    if (value.phase.kind === "finished") {
      const rankings = value.public.finalRankings;
      if (rankings === undefined || rankings.length !== 9) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["public", "finalRankings"],
          message: "finished states must contain all nine final rankings",
        });
      } else {
        const publicPlayerIds = new Set(value.public.players.map((player) => player.playerId));
        const rankingPlayerIds = new Set(rankings.map((standing) => standing.playerId));
        if (rankingPlayerIds.size !== 9 || [...rankingPlayerIds].some((playerId) => !publicPlayerIds.has(playerId))) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["public", "finalRankings"],
            message: "final rankings must identify nine public players",
          });
        }
      }
    }
  });
export type SafeState = z.infer<typeof SafeStateSchema>;

/** HTTP snapshots and WebSocket state bodies use the same safe shape. */
export const SessionSnapshotSchema = SafeStateSchema;
export type SessionSnapshot = SafeState;

export const SnapshotSchema = SessionSnapshotSchema;
export type Snapshot = SessionSnapshot;

export const ResolvedHistorySchema = ResolvedRoundHistorySchema;
export type ResolvedHistory = ResolvedRoundHistory;

// Kept as a named alias for callers that use "self" rather than "viewer" terminology.
export const ViewerOnlySelfProjectionSchema = ViewerSelfProjectionSchema;
export type ViewerOnlySelfProjection = ViewerSelfProjection;
