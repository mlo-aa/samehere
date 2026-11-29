import { z } from "zod";

export const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email address."),
  role: z.enum(["solicitante", "lector"]), // never admin: admins are proven with a wallet signature
});
