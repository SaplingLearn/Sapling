import { useUser } from "@/context/UserContext";

/**
 * Whether this account may see a staff-only page: "pending" until the
 * profile (GET /api/auth/me) says, so an admin is never shown "You don't
 * have admin access" while it loads; "denied" once it has said no, or when
 * no one is signed in.
 */
export function useAdminGate(): "admin" | "pending" | "denied" {
  const { isAdmin, userReady, userId, profileReady } = useUser();
  if (isAdmin) return "admin";
  if (!userReady || (userId && !profileReady)) return "pending";
  return "denied";
}
