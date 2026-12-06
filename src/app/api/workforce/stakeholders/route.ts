import {personaManagementRoutes} from "@/lib/persona-management-route";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const {GET,POST}=personaManagementRoutes("stakeholders");
