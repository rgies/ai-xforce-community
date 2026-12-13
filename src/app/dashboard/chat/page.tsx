import { ChatHeader } from "@/components/chat-header";
import { ChatPanel } from "@/components/chat-panel";
import { validDirectUserId } from "@/lib/direct-policy";
import { getAuth } from "@/lib/auth";
import { validTeamId } from "@/lib/team-access-policy";
import { isAdministrator } from "@/lib/agent-access-policy";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ agent?: string | string[]; team?: string | string[]; conversation?: string | string[]; dm?: string | string[] }> }) {
  const { agent, team, conversation, dm } = await searchParams;
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const isAdmin = isAdministrator(session.user.role);
  const initialAgentId = agent === undefined ? undefined : typeof agent === "string" && /^[A-Za-z0-9_-]{3,80}$/.test(agent) ? agent : "!invalid-agent";
  const initialTeamId = team === undefined ? undefined : team === "global" && isAdmin || validTeamId(team) ? team : "!invalid-team";
  const initialConversationId = typeof conversation === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(conversation) ? conversation : undefined;
  // ?dm=<Benutzer>: Gespräch mit diesem Menschen öffnen (Dashboard, Personalakte).
  const initialPersonId = validDirectUserId(dm) && dm !== session.user.id ? dm : undefined;
  return <section className="stack">
    <ChatHeader/>
    <ChatPanel key={(initialTeamId??"global")+":"+(initialAgentId??"default")+":"+(initialConversationId??"")+":"+(initialPersonId??"")} initialPersonId={initialPersonId} initialAgentId={initialAgentId} initialTeamId={initialTeamId} initialConversationId={initialConversationId} admin={isAdmin} />
  </section>;
}
