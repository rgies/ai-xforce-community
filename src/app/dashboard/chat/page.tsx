import { PageHero } from "@/components/page-hero";
import { ChatHeroMotion } from "@/components/chat-hero-motion";
import { ChatPanel } from "@/components/chat-panel";
import { getAuth } from "@/lib/auth";
import { validTeamId } from "@/lib/team-access-policy";
import { isAdministrator } from "@/lib/agent-access-policy";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ agent?: string | string[]; team?: string | string[] }> }) {
  const { agent, team } = await searchParams;
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const isAdmin = isAdministrator(session.user.role);
  const initialAgentId = agent === undefined ? undefined : typeof agent === "string" && /^[A-Za-z0-9_-]{3,80}$/.test(agent) ? agent : "!invalid-agent";
  const initialTeamId = team === undefined ? undefined : team === "global" && isAdmin || validTeamId(team) ? team : "!invalid-team";
  return <section className="stack">
    <PageHero eyebrow="AI-XFORCE · COMMUNICATION" title="Chat" description="Tausche dich mit deinen KI-Mitarbeitern und Teams aus." motif="chat" visual={<ChatHeroMotion/>}/>
    <ChatPanel key={(initialTeamId??"global")+":"+(initialAgentId??"default")} initialAgentId={initialAgentId} initialTeamId={initialTeamId} />
  </section>;
}
