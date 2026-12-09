import { createAuthClient } from "better-auth/react";
import { adminClient } from "better-auth/client/plugins";
import { portalAc, portalRoles } from "@/lib/portal-roles";

export const authClient = createAuthClient({ plugins: [adminClient({ ac: portalAc, roles: portalRoles })] });
