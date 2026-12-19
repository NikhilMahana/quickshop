import type { ParsedIntent } from "./types.js";

export const SHOPIFY_UCP_MCP = "https://catalog.shopify.com/api/ucp/mcp";
export const DEFAULT_AGENT_PROFILE =
  "https://shopify.dev/ucp/agent-profiles/2026-04-08/valid-with-capabilities.json";

type JsonRpcResult = {
  result?: {
    structuredContent?: UcpSearchContent;
    content?: Array<{ type: string; text?: string }>;
  };
  error?: { message?: string; code?: number };
};

export type UcpSeller = {
  name?: string;
  domain?: string;
  url?: string;
  id?: string;
};

export type UcpVariant = {
  id?: string;
  title?: string;
  price?: { amount?: number; currency?: string };
  checkout_url?: string;
  availability?: { available?: boolean };
  seller?: UcpSeller;
};

export type UcpProduct = {
  id?: string;
  title?: string;
  description?: { html?: string; plain?: string };
  price_range?: {
    min?: { amount?: number; currency?: string };
    max?: { amount?: number; currency?: string };
  };
  media?: Array<{ type?: string; url?: string; alt_text?: string }>;
  variants?: UcpVariant[];
};

export type UcpSearchContent = {
  products?: UcpProduct[];
  pagination?: {
    cursor?: string;
    has_next_page?: boolean;
    total_count?: number;
  };
};

export async function searchCatalog(options: {
  parsed: ParsedIntent;
  limit?: number;
  profileUrl?: string;
}): Promise<{ products: UcpProduct[]; totalCount?: number }> {
  const limit = options.limit ?? 20;
  const catalog: Record<string, unknown> = {
    query: options.parsed.query,
    view: "offer",
    filters: {
      ships_to: {
        country: options.parsed.shipTo.country,
        ...(options.parsed.shipTo.region
          ? { region: options.parsed.shipTo.region }
          : {}),
        ...(options.parsed.shipTo.postalCode
          ? { postal_code: options.parsed.shipTo.postalCode }
          : {}),
      },
      available: true,
      ...(options.parsed.maxPriceCents
        ? { price: { max: options.parsed.maxPriceCents } }
        : {}),
    },
    context: {
      address_country: options.parsed.shipTo.country,
      ...(options.parsed.shipTo.region
        ? { address_region: options.parsed.shipTo.region }
        : {}),
      ...(options.parsed.shipTo.postalCode
        ? { postal_code: options.parsed.shipTo.postalCode }
        : {}),
      intent: options.parsed.intent,
      currency: "USD",
    },
    pagination: { limit },
  };

  const body = {
    jsonrpc: "2.0",
    method: "tools/call",
    id: 1,
    params: {
      name: "search_catalog",
      arguments: {
        meta: {
          "ucp-agent": {
            profile: options.profileUrl ?? DEFAULT_AGENT_PROFILE,
          },
        },
        catalog,
      },
    },
  };

  const res = await fetch(SHOPIFY_UCP_MCP, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw new Error(`Shopify UCP HTTP ${res.status}: ${await res.text()}`);
  }

  const data = (await res.json()) as JsonRpcResult;
  if (data.error) {
    throw new Error(data.error.message ?? `UCP error ${data.error.code}`);
  }

  let content = data.result?.structuredContent;
  if (!content?.products && data.result?.content) {
    for (const c of data.result.content) {
      if (c.type === "text" && c.text) {
        try {
          content = JSON.parse(c.text) as UcpSearchContent;
        } catch {
          // ignore
        }
      }
    }
  }

  return {
    products: content?.products ?? [],
    totalCount: content?.pagination?.total_count,
  };
}
