export const SITE = /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i;

/** The query with an optional site: filter. */
export function queryWithSite(query: string, site: string | null): string {
  return site !== null && SITE.test(site) ? `${query} site:${site}` : query;
}
