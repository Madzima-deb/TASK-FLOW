import { z } from 'zod';

const emailSchema = z
  .string()
  .trim()
  .min(3, 'Email is required')
  .max(254, 'Email must be 254 characters or fewer')
  .email('Enter a valid email address')
  .transform((value) => value.toLowerCase());

export const registerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .max(100, 'Name must be 100 characters or fewer')
      .optional()
      .default(''),
    email: emailSchema,
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password must be 128 characters or fewer'),
  })
  .strict();

export const loginSchema = z
  .object({
    email: emailSchema,
    password: z
      .string()
      .min(1, 'Password is required')
      .max(128, 'Password must be 128 characters or fewer'),
  })
  .strict();
