/* Files never suggested or attached as bid evidence: budgets, projections, demand and
   capacity planning, pricing and contracts. Bid answers and exports can end up outside
   the company; these hold forward capacity, financial or counterparty information.
   The library still lists them for internal search. Used by the Worker and the page. */
const RESTRICTED = /budget|projection|forecast|\bdemand\b|capacity|pipeline|financial|revenue|pricing|price\s*list|quotation|\bcontracts?\b|acquisition|manpower|\bMA Summary\b|dashboard|sellable|customer\s*base/i;

export const restrictedFile = (path) => RESTRICTED.test(String(path || ""));
