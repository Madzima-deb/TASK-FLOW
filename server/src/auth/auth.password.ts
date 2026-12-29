import argon2, { type HashOptions } from 'argon2';
import type { PasswordHasher } from './auth.types.js';

const ARGON2_OPTIONS: HashOptions = {
  type: argon2.argon2id,
  memoryCost: 19456, // 19 MiB (OWASP recommended baseline for argon2id)
  timeCost: 2,
  parallelism: 1,
};

export const createArgon2PasswordHasher = async (): Promise<PasswordHasher> => {
  const dummyHash = await argon2.hash('taskflow-dummy-password-for-timing-equalization', ARGON2_OPTIONS);
  return {
    hash: (password: string) => argon2.hash(password, ARGON2_OPTIONS),
    verify: async (hash: string, password: string) => {
      try {
        return await argon2.verify(hash, password);
      } catch {
        return false;
      }
    },
    dummyHash,
  };
};
