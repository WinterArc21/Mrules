import { z } from "zod";

import {
  DisplayNameSchema,
  ProtocolErrorSchema,
  ProtocolVersionSchema,
  PlayerIdSchema,
  SessionIdSchema,
  SessionTokenSchema,
} from "./common.js";
import { SafeStateSchema } from "./projections.js";

export const CreateSessionRequestSchema = z
  .object({
    version: ProtocolVersionSchema,
    displayName: DisplayNameSchema,
  })
  .strict();
export type CreateSessionRequest = z.infer<typeof CreateSessionRequestSchema>;

export const JoinSessionRequestSchema = z
  .object({
    version: ProtocolVersionSchema,
    sessionId: SessionIdSchema,
    displayName: DisplayNameSchema,
  })
  .strict();
export type JoinSessionRequest = z.infer<typeof JoinSessionRequestSchema>;

export const SessionCredentialsSchema = z
  .object({
    sessionId: SessionIdSchema,
    playerId: PlayerIdSchema,
    token: SessionTokenSchema,
  })
  .strict();
export type SessionCredentials = z.infer<typeof SessionCredentialsSchema>;

const SessionSuccessResponseSchema = z
  .object({
    version: ProtocolVersionSchema,
    credentials: SessionCredentialsSchema,
    snapshot: SafeStateSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.credentials.sessionId !== value.snapshot.sessionId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["credentials", "sessionId"],
        message: "credentials and snapshot must belong to the same session",
      });
    }

    if (value.credentials.playerId !== value.snapshot.self.playerId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["credentials", "playerId"],
        message: "credentials playerId must match snapshot self.playerId",
      });
    }
  });

export const CreateSessionResponseSchema = SessionSuccessResponseSchema;
export type CreateSessionResponse = z.infer<typeof CreateSessionResponseSchema>;

export const JoinSessionResponseSchema = SessionSuccessResponseSchema;
export type JoinSessionResponse = z.infer<typeof JoinSessionResponseSchema>;

export const HttpErrorResponseSchema = z
  .object({
    version: ProtocolVersionSchema,
    error: ProtocolErrorSchema,
  })
  .strict();
export type HttpErrorResponse = z.infer<typeof HttpErrorResponseSchema>;

// Conventional aliases make the endpoint direction explicit without creating a second shape.
export const CreateHttpRequestSchema = CreateSessionRequestSchema;
export const CreateHttpResponseSchema = CreateSessionResponseSchema;
export const JoinHttpRequestSchema = JoinSessionRequestSchema;
export const JoinHttpResponseSchema = JoinSessionResponseSchema;
