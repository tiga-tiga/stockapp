import { z } from "zod";

export const userRoleSchema = z.enum([
  "ADMIN",
  "EDITOR_FULL",
  "EDITOR_QUANTITY",
  "VIEWER",
]);

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(72, "Password too long"); // bcrypt cap

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Invalid email address");

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required"),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const createUserSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  email: emailSchema,
  password: passwordSchema,
  role: userRoleSchema,
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  role: userRoleSchema,
  isActive: z.boolean(),
  // Optional password reset. Empty string -> no change.
  password: z
    .union([passwordSchema, z.literal("")])
    .optional()
    .transform((v) => (v === "" ? undefined : v)),
});
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
