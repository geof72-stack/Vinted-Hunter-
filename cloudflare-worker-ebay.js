const ALLOWED_MARKETS = new Set([
  "EBAY_FR", "EBAY_US", "EBAY_DE", "EBAY_IT",
  "EBAY_ES", "EBAY_NL", "EBAY_BE"
]);

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://geof72-stack.github.io",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Accept, Content-Type",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};

let cachedToken = null;
let tokenExpiresAt = 0;
let cachedUsdEurRate = null;
let usdEurRateExpiresAt = 0;

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr-FR")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function queryWords(query) {
  return [...new Set(normalizeText(query).split(/\s+/).filter(Boolean))];
}

// Les numéros de référence Funko sont facultatifs.
// Les mots descriptifs restent obligatoires.
function containsAllWords(query, title) {
  const ignored = new Set(["funko", "pop"]);
  const required = queryWords(query).filter(
    word => !ignored.has(word) && !/^\d+$/.test(word)
  );
  const available = new Set(queryWords(title));
  return required.every(word => available.has(word));
}

function getDiscoveryQueries(query) {
  const words = queryWords(query).filter(
    word => word !== "funko" && word !== "pop"
  );
  return [...new Set([query.trim(), ...words].filter(Boolean))];
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders
  });
}

async function getEbayToken(env) {
  if (cachedToken && Date.now() < tokenExpiresAt - 60000) {
    return cachedToken;
  }

  const credentials = btoa(
    `${env.EBAY_CLIENT_ID}:${env.EBAY_CLIENT_SECRET}`
  );

  const response = await fetch(
    "https://api.ebay.com/identity/v1/oauth2/token",
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${credentials}`,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body:
        "grant_type=client_credentials&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope"
    }
  );

  const data = await response.json();

  if (!response.ok || !data.access_token) {
    throw new Error(
      data.error_description || data.error ||
      "Authentification eBay impossible."
    );
  }

  cachedToken = data.access_token;
  tokenExpiresAt = Date.now() + Number(data.expires_in || 7200) * 1000;
  return cachedToken;
}

async function getUsdEurRate() {
  if (cachedUsdEurRate && Date.now() < usdEurRateExpiresAt) {
    return cachedUsdEurRate;
  }

  const response = await fetch(
    "https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR",
    { signal: AbortSignal.timeout(8000) }
  );
  if (!response.ok) {
    throw new Error(`Taux USD/EUR indisponible (HTTP ${response.status}).`);
  }

  const data = await response.json();
  const rate = Number(data?.rates?.EUR);
  if (!Number.isFinite(rate) || rate <= 0 || !data?.date) {
    throw new Error("Réponse de change USD/EUR invalide.");
  }

  cachedUsdEurRate = {
    base: "USD",
    quote: "EUR",
    rate,
    date: data.date,
    source: "Frankfurter (taux de référence BCE)"
  };
  // Cache court : permet de prendre en compte le nouveau taux publié dans la journée.
  usdEurRateExpiresAt = Date.now() + 30 * 60 * 1000;
  return cachedUsdEurRate;
}

function getMarketLanguage(marketplace) {
  const languages = {
    EBAY_FR: "fr-FR",
    EBAY_US: "en-US",
    EBAY_DE: "de-DE",
    EBAY_IT: "it-IT",
    EBAY_ES: "es-ES",
    EBAY_NL: "nl-NL",
    EBAY_BE: "fr-BE"
  };
  return languages[marketplace] || "fr-FR";
}

function ebayHeaders(token, marketplace) {
  return {
    Authorization: `Bearer ${token}`,
    "X-EBAY-C-MARKETPLACE-ID": marketplace,
    "Accept-Language": getMarketLanguage(marketplace)
  };
}

function extractShipping(item) {
  const currency = item?.price?.currency;
  const options = Array.isArray(item?.shippingOptions) ? item.shippingOptions : [];
  const usable = options.flatMap(option => {
    const cost = option?.shippingCost;
    if (cost?.value != null && cost?.currency === currency) {
      const value = Number(cost.value);
      return Number.isFinite(value) && value >= 0
        ? [{ value, currency, type: option.shippingCostType || null }]
        : [];
    }
    if (option?.shippingCostType === "FREE" && currency) {
      return [{ value: 0, currency, type: "FREE" }];
    }
    return [];
  }).sort((a, b) => a.value - b.value);

  return usable[0] || {
    value: null,
    currency: null,
    type: options[0]?.shippingCostType || null
  };
}

async function searchMarketplace(token, marketplace, query, limit) {
  const url = new URL(
    "https://api.ebay.com/buy/browse/v1/item_summary/search"
  );
  url.searchParams.set("q", query);
  url.searchParams.set("limit", String(limit));
  // Pour eBay US, demander les annonces livrables en France afin que les frais
  // renvoyés par Browse API correspondent à la destination de l’acheteur.
  if (marketplace === "EBAY_US") {
    url.searchParams.set("filter", "deliveryCountry:FR");
  }

  const response = await fetch(url.toString(), {
    headers: ebayHeaders(token, marketplace)
  });

  const data = await response.json();

  if (!response.ok) {
    return {
      error: data.errors?.[0]?.message ||
        `Erreur eBay HTTP ${response.status}`,
      items: [],
      total: 0
    };
  }

  return {
    total: Number(data.total || 0),
    items: (data.itemSummaries || []).map(item => {
      const shipping = extractShipping(item);
      return {
        itemId: item.itemId,
        legacyItemId: item.legacyItemId,
        title: item.title || "",
        price: item.price?.value,
        currency: item.price?.currency,
        shippingCost: shipping.value,
        shippingCurrency: shipping.currency,
        shippingCostType: shipping.type,
        image: item.image?.imageUrl,
        url: item.itemWebUrl,
        condition: item.condition,
        location: item.itemLocation?.city
      };
    })
  };
}

async function discoverMarketplaceItems(token, marketplace, query, limit) {
  const discoveryQueries = getDiscoveryQueries(query);

  // Recherches simultanées dans chaque marché.
  const results = await Promise.all(
    discoveryQueries.map(async discoveryQuery => {
      try {
        return {
          query: discoveryQuery,
          result: await searchMarketplace(
            token, marketplace, discoveryQuery, limit
          )
        };
      } catch (error) {
        return {
          query: discoveryQuery,
          result: {
            error: error?.message || String(error),
            items: [],
            total: 0
          }
        };
      }
    })
  );

  const allItems = new Map();
  const queryErrors = [];
  const queryStats = {};

  for (const entry of results) {
    const result = entry.result;

    queryStats[entry.query] = {
      api_total: result.total || 0,
      received: result.items?.length || 0
    };

    if (result.error) {
      queryErrors.push({
        query: entry.query,
        error: result.error
      });
      continue;
    }

    for (const item of result.items || []) {
      const id = item.itemId || item.legacyItemId || item.url;
      if (id && !allItems.has(id)) allItems.set(id, item);
    }
  }

  return {
    discovery_queries: discoveryQueries,
    query_stats: queryStats,
    query_errors: queryErrors,
    items: [...allItems.values()]
  };
}

function filterMarketplaceItems(query, items) {
  return items
    .filter(item => containsAllWords(query, item.title))
    .map(item => ({ ...item, match_source: "title" }));
}

async function searchAndFilterMarketplace(token, marketplace, query, limit) {
  const discovery = await discoverMarketplaceItems(
    token, marketplace, query, limit
  );

  const items = filterMarketplaceItems(query, discovery.items);

  return {
    total: items.length,
    count: items.length,
    api_total: discovery.items.length,
    discovery_queries: discovery.discovery_queries,
    query_stats: discovery.query_stats,
    query_errors: discovery.query_errors,
    title_search: true,
    description_search: false,
    detail_limit_per_market: null,
    items
  };
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method !== "GET") {
      return json({ error: "Méthode non autorisée." }, 405);
    }

    const url = new URL(request.url);

    if (url.pathname === "/") {
      return json({
        status: "CotePop eBay multi-marchés prêt",
        title_search: true,
        description_search: false,
        numeric_reference_optional: true,
        shipping_costs: true,
        usd_eur_exchange_rate: true,
        markets: [...ALLOWED_MARKETS]
      });
    }

    if (url.pathname !== "/multi-search" && url.pathname !== "/search") {
      return json({ error: "Route inconnue." }, 404);
    }

    if (!env.EBAY_CLIENT_ID || !env.EBAY_CLIENT_SECRET) {
      return json({
        error: "Identifiants eBay manquants dans Cloudflare."
      }, 500);
    }

    try {
      const query = (url.searchParams.get("q") || "").trim();
      if (!query) return json({ error: "Paramètre q manquant." }, 400);

      const requestedLimit = Number(
        url.searchParams.get("limit") || DEFAULT_LIMIT
      );
      const limit = Math.min(
        MAX_LIMIT,
        Math.max(1, Number.isFinite(requestedLimit)
          ? Math.floor(requestedLimit) : DEFAULT_LIMIT)
      );

      const requested = url.pathname === "/search"
        ? ["EBAY_FR"]
        : (
            url.searchParams.get("marketplaces") ||
            "EBAY_FR,EBAY_US,EBAY_DE,EBAY_IT,EBAY_ES,EBAY_NL,EBAY_BE"
          )
            .split(",")
            .map(value => value.trim())
            .filter(value => ALLOWED_MARKETS.has(value));

      const markets = [...new Set(requested)];
      if (!markets.length) {
        return json({ error: "Aucun marché autorisé demandé." }, 400);
      }

      const token = await getEbayToken(env);
      const results = {};

      // Marchés successifs, requêtes parallèles par marché.
      for (const market of markets) {
        results[market] = await searchAndFilterMarketplace(
          token, market, query, limit
        );
      }

      let exchange_rate = null;
      let exchange_rate_error = null;
      if (markets.includes("EBAY_US")) {
        try {
          exchange_rate = await getUsdEurRate();
        } catch (error) {
          exchange_rate_error = error?.message || String(error);
        }
      }

      if (url.pathname === "/search") {
        return json(results.EBAY_FR || { items: [], total: 0 });
      }

      return json({
        query,
        markets: results,
        exchange_rate,
        exchange_rate_error,
        title_search: true,
        description_search: false,
        numeric_reference_optional: true,
        detail_limit_per_market: null,
        limit_per_query: limit
      });
    } catch (error) {
      return json({
        error: "Erreur Worker eBay.",
        details: error?.message || String(error)
      }, 500);
    }
  }
};
