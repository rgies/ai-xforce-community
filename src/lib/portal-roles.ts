import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements, userAc } from "better-auth/plugins/admin/access";

/**
 * Portalrollen für Better Auth (Server und Client).
 * Systembetreuer („operator“): Benutzerverwaltung ohne Impersonation; Administratorkonten schützt
 * zusätzlich der Hook in `auth.ts` (`operatorUserAdminViolation`).
 */
export const portalAc = createAccessControl({ ...defaultStatements });
export const portalRoles = {
  admin: portalAc.newRole({ ...adminAc.statements }),
  user: portalAc.newRole({ ...userAc.statements }),
  operator: portalAc.newRole({
    user: ["create", "list", "set-role", "ban", "delete", "set-password", "get", "update"],
    session: ["list", "revoke"],
  }),
};
