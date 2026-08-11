import { z } from "zod";

/** The only wire version implemented by this package. */
export const PROTOCOL_VERSION = 1 as const;

export const ProtocolVersionSchema = z.literal(PROTOCOL_VERSION);
export type ProtocolVersion = z.infer<typeof ProtocolVersionSchema>;

const opaqueIdPattern = /^\S+$/;

/** Opaque identifiers are deliberately not tied to a UUID implementation. */
export const OpaqueIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(opaqueIdPattern, "must be a non-empty string without whitespace");

export const SessionIdSchema = OpaqueIdSchema;
export const PlayerIdSchema = OpaqueIdSchema;
export const PhaseIdSchema = OpaqueIdSchema;
export const CommandIdSchema = OpaqueIdSchema;
export const SessionTokenSchema = OpaqueIdSchema;

export type SessionId = z.infer<typeof SessionIdSchema>;
export type PlayerId = z.infer<typeof PlayerIdSchema>;
export type PhaseId = z.infer<typeof PhaseIdSchema>;
export type CommandId = z.infer<typeof CommandIdSchema>;
export type SessionToken = z.infer<typeof SessionTokenSchema>;

export const DisplayNameSchema = z
  .string()
  .min(1)
  .max(64)
  .refine((value) => value.trim().length > 0, "must contain a non-whitespace character");
export type DisplayName = z.infer<typeof DisplayNameSchema>;

export const SideSchema = z.enum(["yes", "no"]);
export type Side = z.infer<typeof SideSchema>;

export const EffectiveSideSchema = z.union([SideSchema, z.literal("hidden")]);
export type EffectiveSide = z.infer<typeof EffectiveSideSchema>;

export const PhaseKindSchema = z.enum([
  "lobby",
  "forecast",
  "final",
  "switch",
  "replay",
  "finished",
]);
export type PhaseKind = z.infer<typeof PhaseKindSchema>;

export const ReplayStatusSchema = z.enum(["in-progress", "finished"]);
export type ReplayStatus = z.infer<typeof ReplayStatusSchema>;

export const AbilityStatusSchema = z.enum(["available", "unavailable", "exhausted"]);
export type AbilityStatus = z.infer<typeof AbilityStatusSchema>;

export const ErrorCodeSchema = z.enum([
  "invalid_request",
  "unauthenticated",
  "session_not_found",
  "phase_mismatch",
  "command_rejected",
  "command_duplicate",
  "not_allowed",
  "internal_error",
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const NonNegativeIntegerSchema = z.number().finite().int().nonnegative();
export const IntegerSchema = z.number().finite().int();

export type NonNegativeInteger = z.infer<typeof NonNegativeIntegerSchema>;
export type Integer = z.infer<typeof IntegerSchema>;

export const ProtocolErrorSchema = z
  .object({
    code: ErrorCodeSchema,
    message: z.string().min(1).max(512),
    commandId: CommandIdSchema.optional(),
    phaseId: PhaseIdSchema.optional(),
  })
  .strict();
export type ProtocolError = z.infer<typeof ProtocolErrorSchema>;
