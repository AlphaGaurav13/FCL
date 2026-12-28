import { z } from 'zod';
import { orgRoleSchema } from './rbac.js';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Please provide a valid email address.')
  .max(254);

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`)
  .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters long.`);

export const registerRequestSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(100),
  email: emailSchema,
  password: passwordSchema,
});

export const loginRequestSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required.').max(PASSWORD_MAX_LENGTH),
});

export const forgotPasswordRequestSchema = z.object({
  email: emailSchema,
});

export const resetPasswordRequestSchema = z.object({
  token: z.string().trim().min(20, 'Invalid password reset token.').max(256),
  newPassword: passwordSchema,
});

export const changePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.').max(PASSWORD_MAX_LENGTH),
  newPassword: passwordSchema,
});

export const publicUserSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  email: z.string().email(),
  isActive: z.boolean(),
  emailVerifiedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type PublicUser = z.infer<typeof publicUserSchema>;

export const authSessionPayloadSchema = z.object({
  user: publicUserSchema,
  accessToken: z.string().min(1),
  accessTokenExpiresInSeconds: z.number().int().positive(),
});

export type AuthSessionPayload = z.infer<typeof authSessionPayloadSchema>;

export const sessionInfoSchema = z.object({
  id: z.string().min(1),
  userAgent: z.string().nullable(),
  ipAddress: z.string().nullable(),
  lastUsedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
  createdAt: z.string().datetime(),
  isCurrent: z.boolean(),
});

export type SessionInfo = z.infer<typeof sessionInfoSchema>;

export const organizationSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  description: z.string().nullable(),
  isActive: z.boolean(),
  role: orgRoleSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type OrganizationSummary = z.infer<typeof organizationSummarySchema>;

export const currentUserResponseSchema = z.object({
  user: publicUserSchema,
  sessionId: z.string().min(1),
  organizations: z.array(organizationSummarySchema),
});

export type CurrentUserResponse = z.infer<typeof currentUserResponseSchema>;

export const csrfTokenResponseSchema = z.object({
  csrfToken: z.string().min(1),
});

export const createOrganizationRequestSchema = z.object({
  name: z.string().trim().min(2, 'Organization name must be at least 2 characters.').max(100),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(64)
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      'Slug must contain lowercase letters, numbers, and hyphens.',
    )
    .optional(),
  description: z.string().trim().max(500).optional(),
});

export const updateOrganizationRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    description: z.string().trim().max(500).nullable().optional(),
  })
  .refine(
    (data) => data.name !== undefined || data.description !== undefined,
    'At least one field must be provided for update.',
  );

export const memberSummarySchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  organizationId: z.string().min(1),
  role: orgRoleSchema,
  user: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    email: z.string().email(),
  }),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type MemberSummary = z.infer<typeof memberSummarySchema>;

export const addMemberRequestSchema = z.object({
  email: emailSchema,
  role: orgRoleSchema,
});

export const updateMemberRoleRequestSchema = z.object({
  role: orgRoleSchema,
});

export const auditLogEntrySchema = z.object({
  id: z.string().min(1),
  actorUserId: z.string().nullable(),
  organizationId: z.string().nullable(),
  action: z.string().min(1),
  targetType: z.string().min(1),
  targetId: z.string().nullable(),
  ipAddress: z.string().nullable(),
  requestId: z.string().nullable(),
  metadata: z.record(z.unknown()),
  createdAt: z.string().datetime(),
});

export type AuditLogEntry = z.infer<typeof auditLogEntrySchema>;

export type RegisterRequest = z.infer<typeof registerRequestSchema>;
export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type ForgotPasswordRequest = z.infer<typeof forgotPasswordRequestSchema>;
export type ResetPasswordRequest = z.infer<typeof resetPasswordRequestSchema>;
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;
export type CreateOrganizationRequest = z.infer<typeof createOrganizationRequestSchema>;
export type UpdateOrganizationRequest = z.infer<typeof updateOrganizationRequestSchema>;
export type AddMemberRequest = z.infer<typeof addMemberRequestSchema>;
export type UpdateMemberRoleRequest = z.infer<typeof updateMemberRoleRequestSchema>;
