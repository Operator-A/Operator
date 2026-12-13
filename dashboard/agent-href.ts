// Where a link about an agent goes (decided 2026-12-13): agent pages are gone, so it opens the agent's runs on Activity,
// searched by its id. Every link to an agent goes through here, so none points at a removed page. Pure.

export const agentHref = (agentId: string): string => `/activity?q=${encodeURIComponent(agentId)}`;
