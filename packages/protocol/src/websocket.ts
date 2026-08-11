import { z } from "zod";

import {
  CommandIdSchema,
  PhaseIdSchema,
  ProtocolErrorSchema,
  ProtocolVersionSchema,
  SessionTokenSchema,
} from "./common.js";
import {
  ForecastSubmissionSchema,
  FinalSubmissionSchema,
  SafeStateSchema,
  SwitchSubmissionSchema,
} from "./projections.js";

export const WsHelloBodySchema = z
  .object({
    token: SessionTokenSchema,
  })
  .strict();
export type WsHelloBody = z.infer<typeof WsHelloBodySchema>;

export const WsHelloFrameSchema = z
  .object({
    version: ProtocolVersionSchema,
    type: z.literal("hello"),
    body: WsHelloBodySchema,
  })
  .strict();
export type WsHelloFrame = z.infer<typeof WsHelloFrameSchema>;

export const LobbyStartPayloadSchema = z.object({}).strict();
export type LobbyStartPayload = z.infer<typeof LobbyStartPayloadSchema>;

export const ForecastSubmitPayloadSchema = ForecastSubmissionSchema;
export type ForecastSubmitPayload = z.infer<typeof ForecastSubmitPayloadSchema>;

export const FinalSubmitPayloadSchema = FinalSubmissionSchema;
export type FinalSubmitPayload = z.infer<typeof FinalSubmitPayloadSchema>;

export const SwitchSubmitPayloadSchema = SwitchSubmissionSchema;
export type SwitchSubmitPayload = z.infer<typeof SwitchSubmitPayloadSchema>;

export const LobbyStartCommandSchema = z
  .object({
    version: ProtocolVersionSchema,
    type: z.literal("command"),
    commandId: CommandIdSchema,
    phaseId: PhaseIdSchema,
    name: z.literal("lobby.start"),
    payload: LobbyStartPayloadSchema,
  })
  .strict();
export type LobbyStartCommand = z.infer<typeof LobbyStartCommandSchema>;

export const ForecastSubmitCommandSchema = z
  .object({
    version: ProtocolVersionSchema,
    type: z.literal("command"),
    commandId: CommandIdSchema,
    phaseId: PhaseIdSchema,
    name: z.literal("forecast.submit"),
    payload: ForecastSubmitPayloadSchema,
  })
  .strict();
export type ForecastSubmitCommand = z.infer<typeof ForecastSubmitCommandSchema>;

export const FinalSubmitCommandSchema = z
  .object({
    version: ProtocolVersionSchema,
    type: z.literal("command"),
    commandId: CommandIdSchema,
    phaseId: PhaseIdSchema,
    name: z.literal("final.submit"),
    payload: FinalSubmitPayloadSchema,
  })
  .strict();
export type FinalSubmitCommand = z.infer<typeof FinalSubmitCommandSchema>;

export const SwitchSubmitCommandSchema = z
  .object({
    version: ProtocolVersionSchema,
    type: z.literal("command"),
    commandId: CommandIdSchema,
    phaseId: PhaseIdSchema,
    name: z.literal("switch.submit"),
    payload: SwitchSubmitPayloadSchema,
  })
  .strict();
export type SwitchSubmitCommand = z.infer<typeof SwitchSubmitCommandSchema>;

/** Complete command frames are discriminated by name, so payloads cannot cross commands. */
export const WsCommandEnvelopeSchema = z.discriminatedUnion("name", [
  LobbyStartCommandSchema,
  ForecastSubmitCommandSchema,
  FinalSubmitCommandSchema,
  SwitchSubmitCommandSchema,
]);
export type WsCommandEnvelope = z.infer<typeof WsCommandEnvelopeSchema>;

export const WsCommandSchema = WsCommandEnvelopeSchema;
export type WsCommand = WsCommandEnvelope;

export const WsClientFrameSchema = z.union([
  WsHelloFrameSchema,
  LobbyStartCommandSchema,
  ForecastSubmitCommandSchema,
  FinalSubmitCommandSchema,
  SwitchSubmitCommandSchema,
]);
export type WsClientFrame = z.infer<typeof WsClientFrameSchema>;

export const WsStateFrameSchema = z
  .object({
    version: ProtocolVersionSchema,
    type: z.literal("state"),
    body: SafeStateSchema,
  })
  .strict();
export type WsStateFrame = z.infer<typeof WsStateFrameSchema>;

export const WsErrorFrameSchema = z
  .object({
    version: ProtocolVersionSchema,
    type: z.literal("error"),
    body: ProtocolErrorSchema,
  })
  .strict();
export type WsErrorFrame = z.infer<typeof WsErrorFrameSchema>;

export const WsServerFrameSchema = z.discriminatedUnion("type", [
  WsStateFrameSchema,
  WsErrorFrameSchema,
]);
export type WsServerFrame = z.infer<typeof WsServerFrameSchema>;

export const WsFrameSchema = z.union([WsClientFrameSchema, WsServerFrameSchema]);
export type WsFrame = z.infer<typeof WsFrameSchema>;

// Short aliases for callers that use the protocol terminology without the Ws prefix.
export const HelloFrameSchema = WsHelloFrameSchema;
export const CommandEnvelopeSchema = WsCommandEnvelopeSchema;
export const StateFrameSchema = WsStateFrameSchema;
export const ErrorFrameSchema = WsErrorFrameSchema;
