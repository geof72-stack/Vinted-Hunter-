const ALLOWED_ORIGIN = "https://geof72-stack.github.io";

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Accept, Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

// ==========================================
// NORMALISATION DES TEXTES
// ==========================================

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr-FR")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// ==========================================
// EXCLUSION DES ANNONCES SIGNÉES OU ABÎMÉES
// ==========================================

const EXCLUDED_TERMS = [
  "signe",
  "signee",
  "signed",
  "signature",
  "damage",
  "damaged",
  "abimee",
  "abime",
  "autographed",
  "autograph"
];

function hasExcludedCondition(...values) {
  const text = normalizeText(
    values.filter(value => value != null).join(" ")
  );

  const words = new Set(text.split(/\s+/).filter(Boolean));

  return EXCLUDED_TERMS.some(term => words.has(term));
}

// ==========================================
// FILTRE INTERQUARTILE (IQR)
// ==========================================

function percentile(values, p) {
  const position = (values.length - 1) * p;
  const lower = Math.floor(position);
  const fraction = position - lower;

  return values[lower] +
    (values[Math.min(lower + 1, values.length - 1)] - values[lower]) * fraction;
}

function filterIQRByCurrency(listings) {
  const groups = new Map();

  for (const item of listings) {
    const currency = item.currency || "ABSENTE";

    if (!groups.has(currency)) {
      groups.set(currency, []);
    }

    groups.get(currency).push(item);
  }

  const retained = [];
  const excluded = [];

  for (const [currency, items] of groups) {
    const sorted = items
      .map(item => Number(item.price))
      .sort((a, b) => a - b);

    // Pas de filtre IQR avec moins de 4 annonces.
    if (sorted.length < 4) {
      retained.push(...items);
      continue;
    }

    const q1 = percentile(sorted, 0.25);
    const q3 = percentile(sorted, 0.75);
    const iqr = q3 - q1;

    const lowerBound = q1 - 1.5 * iqr;
    const upperBound = q3 + 1.5 * iqr;

    for (const item of items) {
      const price = Number(item.price);

      if (price >= lowerBound && price <= upperBound) {
        retained.push(item);
      } else {
        excluded.push(item);
      }
    }
  }

  return { retained, excluded };
}

// ==========================================
// FILTRAGE STRICT DES MOTS DE RECHERCHE
// ==========================================

function matchesQuery(title, queryWords) {
  const titleWords = normalizeText(title)
    .split(/\s+/)
    .filter(Boolean);

  return queryWords.every(word => titleWords.includes(word));
}

// ==========================================
// NORMALISATION DES RÉSULTATS VINTED REEFAPI
// ==========================================

// ReefAPI renvoie le nom de marque sur les annonces.
// Quand ce champ est présent, on vérifie aussi qu'il correspond
// exactement à Funko ou Funko Pop.
function isAllowedFunkoBrand(item) {
  const rawBrand =
    item.brand?.name ??
    item.brand ??
    item.brand_name ??
    "";

  // Le filtre brand_ids côté ReefAPI reste la protection principale.
  // Certains résultats peuvent ne pas exposer le nom de marque.
  if (!rawBrand) return true;

  const brand = normalizeText(rawBrand);
  return brand === "funko" || brand === "funko pop";
}

function normalizeReefItem(item) {
  const priceObject =
    item.price && typeof item.price === "object"
      ? item.price
      : null;

  const price = Number(
    priceObject?.amount ??
    item.price
  );

  const currency = String(
    priceObject?.currency ||
    item.currency ||
    "EUR"
  ).toUpperCase();

  let itemUrl = item.url || "";

  if (itemUrl && itemUrl.startsWith("/")) {
    itemUrl = "https://www.vinted.fr" + itemUrl;
  }

  return {
    id: item.id,
    title: item.title || "Annonce Vinted",
    description: item.description || item.body || "",
    price,
    currency,
    url: itemUrl,
    condition: item.condition || ""
  };
}

// ==========================================
// RECHERCHE VINTED API.SH
// ==========================================

async function searchVintedApiSh(q, brandIds, queryWords, env) {
  if (!env.APISH_API_KEY) {
    throw new Error("Clé APISH_API_KEY absente.");
  }

  const apiUrl = new URL(
    "https://api.api.sh/vinted/v1/search"
  );

  apiUrl.searchParams.set("q", q);
  apiUrl.searchParams.set("country", "FR");
  apiUrl.searchParams.set("sort", "relevance");
  apiUrl.searchParams.set("page", "1");
  apiUrl.searchParams.set("brand_ids", brandIds.join(","));

  const upstream = await fetch(apiUrl.toString(), {
    headers: {
      "x-api-key": env.APISH_API_KEY,
      "Accept": "application/json"
    },
    signal: AbortSignal.timeout(30000)
  });

  const bodyText = await upstream.text();

  let body;

  try {
    body = JSON.parse(bodyText);
  } catch {
    body = { error: bodyText.slice(0, 500) };
  }

  if (!upstream.ok || body?.success === false) {
    throw new Error(
      body?.error ||
      body?.message ||
      `HTTP ${upstream.status}`
    );
  }

  const items = Array.isArray(body.items)
    ? body.items
    : [];

  const filteredItems = items
    .filter(item => {
      return !hasExcludedCondition(
        item.title,
        item.description,
        item.body,
        item.condition
      );
    })
    .map(item => ({
      id: item.id,
      title: item.title || "Annonce Vinted",
      description: item.description || item.body || "",
      price: Number(item.price),
      currency: String(item.currency || "EUR").toUpperCase(),
      url: item.url || "",
      condition: item.condition || ""
    }))
    .filter(item => {
      if (
        !Number.isFinite(item.price) ||
        item.price <= 0 ||
        item.currency !== "EUR"
      ) {
        return false;
      }

      return matchesQuery(item.title, queryWords);
    });

  return {
    query: body.query || q,
    country: body.country || "FR",
    total: filteredItems.length,
    count: filteredItems.length,
    api_total: Number(body.total || items.length),
    raw_count: items.length,
    excluded_count: items.length - filteredItems.length,
    next_page: body.next_page ?? null,
    credits_used: body.credits_used ?? null,
    cached: body.cached ?? null,
    title_only: true,
    excluded_terms: EXCLUDED_TERMS,
    items: filteredItems,
    provider: "apish",
    fallback_used: false
  };
}

// ==========================================
// RECHERCHE VINTED REEFAPI
// ==========================================

async function searchVintedReefApi(q, brandIds, queryWords, env, apishError) {
  if (!env.REEFAPI_API_KEY) {
    throw new Error(
      "Clé REEFAPI_API_KEY absente dans Cloudflare."
    );
  }

  const reefResponse = await fetch(
    "https://api.reefapi.com/vinted/v1/catalog_search",
    {
      method: "POST",
      headers: {
        "x-api-key": env.REEFAPI_API_KEY,
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      body: JSON.stringify({
        query: q,
        tld: "fr",
        brand_ids: brandIds.map(String),
        per_page: 96,
        order: "newest_first"
      }),
      signal: AbortSignal.timeout(60000)
    }
  );

  const reefText = await reefResponse.text();

  let reefBody;

  try {
    reefBody = JSON.parse(reefText);
  } catch {
    reefBody = {
      error: reefText.slice(0, 500)
    };
  }

  if (
    !reefResponse.ok ||
    reefBody?.ok === false ||
    reefBody?.success === false
  ) {
    const errorMessage =
      reefBody?.error?.message ||
      reefBody?.error ||
      reefBody?.message ||
      `HTTP ${reefResponse.status}`;

    throw new Error(errorMessage);
  }

  const reefItems = Array.isArray(reefBody?.data?.items)
    ? reefBody.data.items
    : [];

  const normalizedItems = reefItems
    .filter(item => {
      return isAllowedFunkoBrand(item);
    })
    .filter(item => {
      return !hasExcludedCondition(
        item.title,
        item.description,
        item.body,
        item.condition
      );
    })
    .map(normalizeReefItem)
    .filter(item => {
      if (
        !Number.isFinite(item.price) ||
        item.price <= 0 ||
        item.currency !== "EUR"
      ) {
        return false;
      }

      return matchesQuery(item.title, queryWords);
    });

  return {
    query: q,
    country: "FR",
    total: normalizedItems.length,
    count: normalizedItems.length,
    api_total: Number(
      reefBody?.data?.pagination?.total_entries ||
      normalizedItems.length
    ),
    raw_count: reefItems.length,
    excluded_count: reefItems.length - normalizedItems.length,
    next_page: null,
    credits_used: reefBody?.meta?.credits_used ?? null,
    cached: reefBody?.meta?.cache_hit ?? null,
    title_only: true,
    excluded_terms: EXCLUDED_TERMS,
    items: normalizedItems,
    provider: "reefapi",
    fallback_used: true,
    apish_error: apishError
  };
}

// ==========================================
// WORKER
// ==========================================

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(origin)
      });
    }

    if (request.method !== "GET") {
      return json(
        { error: "Méthode non autorisée" },
        405,
        origin
      );
    }

    if (url.pathname === "/") {
      return json({
        status: "CotePop Leboncoin + Vinted + Whatnot prêt",
        version: "2.2",
        excluded_terms: EXCLUDED_TERMS
      }, 200, origin);
    }

    if (
      url.pathname !== "/search" &&
      url.pathname !== "/vinted-search" &&
      url.pathname !== "/whatnot-search"
    ) {
      return json(
        { error: "Route inconnue" },
        404,
        origin
      );
    }

    const q = (url.searchParams.get("q") || "")
      .trim()
      .slice(0, 140);

    if (!q) {
      return json({
        error: "Le paramètre q est obligatoire."
      }, 400, origin);
    }

    const queryWords = normalizeText(q)
      .split(/\s+/)
      .filter(Boolean);

    // ==========================================
    // WHATNOT
    // ==========================================

    if (url.pathname === "/whatnot-search") {
      if (!env.WHATNOT_API_KEY) {
        return json({
          error: "Clé WHATNOT_API_KEY absente dans Cloudflare."
        }, 503, origin);
      }

      const minPrice = url.searchParams.get("min_price");
      const maxPrice = url.searchParams.get("max_price");

      async function searchWhatnot(sellerCountry = null) {
        const apiUrl = new URL(
          "https://whatnot-scraper.omkar.cloud/search/listings"
        );

        apiUrl.searchParams.set("query", q);
        apiUrl.searchParams.set("buying_format", "buy_it_now");
        apiUrl.searchParams.set("sort", "newest");
        apiUrl.searchParams.set("limit", "50");

        if (sellerCountry) {
          apiUrl.searchParams.set("seller_country", sellerCountry);
        }

        if (minPrice) {
          apiUrl.searchParams.set("min_price", minPrice);
        }

        if (maxPrice) {
          apiUrl.searchParams.set("max_price", maxPrice);
        }

        const upstream = await fetch(apiUrl.toString(), {
          headers: {
            "API-Key": env.WHATNOT_API_KEY,
            "Accept": "application/json"
          },
          signal: AbortSignal.timeout(30000)
        });

        const bodyText = await upstream.text();

        let body;

        try {
          body = JSON.parse(bodyText);
        } catch {
          body = { error: bodyText.slice(0, 500) };
        }

        if (!upstream.ok) {
          throw new Error(
            body?.message ||
            body?.error ||
            `HTTP ${upstream.status}`
          );
        }

        return {
          body,
          listings: Array.isArray(body.listings)
            ? body.listings
            : []
        };
      }

      try {
        const dollarResponse = await searchWhatnot();
        const frenchResponse = await searchWhatnot("FR");

        // Fusion et dédoublonnage
        const uniqueListings = new Map();

        for (const item of [
          ...frenchResponse.listings,
          ...dollarResponse.listings
        ]) {
          const id = String(item.id || "");

          if (!id || uniqueListings.has(id)) {
            continue;
          }

          uniqueListings.set(id, item);
        }

        // Filtrage des annonces
        const rawListings = [...uniqueListings.values()];

        const allListings = rawListings
          .filter(item => {
            if (
              String(item.buying_format || "").toLowerCase() !==
              "buy_it_now"
            ) {
              return false;
            }

            if (
              String(item.status || "").toLowerCase() !== "active"
            ) {
              return false;
            }

            if (hasExcludedCondition(
              item.title,
              item.description,
              item.subtitle,
              item.condition
            )) {
              return false;
            }

            return matchesQuery(item.title, queryWords);
          })
          .map(item => ({
            id: item.id,
            title: item.title || "Annonce Whatnot",
            description: item.description || "",
            price: Number(item.price),
            currency: String(item.currency || "").toUpperCase(),
            url: item.link || "",
            image: item.image || "",
            images: Array.isArray(item.images)
              ? item.images
              : [],
            condition: item.subtitle || item.condition || "",
            quantity: item.quantity ?? null,
            seller: item.seller?.username || "",
            seller_url: item.seller?.link || "",
            seller_rating: item.seller?.rating ?? null,
            review_count: item.seller?.review_count ?? null,
            created_at: item.created_at || "",
            buying_format: item.buying_format
          }))
          .filter(item =>
            Number.isFinite(item.price) &&
            item.price > 0
          );

        // Filtre IQR par devise
        const iqrResult = filterIQRByCurrency(allListings);

        const retainedListings = iqrResult.retained;
        const excludedListings = iqrResult.excluded;

        const euroListings = retainedListings.filter(item =>
          item.currency === "EUR"
        );

        const dollarListings = retainedListings.filter(item =>
          item.currency === "USD"
        );

        const otherListings = retainedListings.filter(item =>
          item.currency !== "EUR" &&
          item.currency !== "USD"
        );

        const currencyCounts = {};

        for (const item of retainedListings) {
          const currency = item.currency || "ABSENTE";

          currencyCounts[currency] =
            (currencyCounts[currency] || 0) + 1;
        }

        return json({
          query: q,
          total: retainedListings.length,
          count: retainedListings.length,
          title_only: true,
          strict_title_match: true,
          excluded_terms: EXCLUDED_TERMS,
          category_filter: null,
          buying_format: "buy_it_now",
          european_countries_searched: ["FR"],
          currency_filter: null,
          currency_counts: currencyCounts,
          euro_count: euroListings.length,
          dollar_count: dollarListings.length,
          other_count: otherListings.length,
          raw_count: rawListings.length,
          condition_excluded_count:
            rawListings.length - allListings.length,
          iqr_excluded_count: excludedListings.length,
          euro_listings: euroListings,
          dollar_listings: dollarListings,
          other_listings: otherListings,
          listings: retainedListings,
          has_more:
            frenchResponse.body.has_more === true ||
            dollarResponse.body.has_more === true
        }, 200, origin);

      } catch (error) {
        return json({
          error: "Impossible de récupérer les annonces Whatnot.",
          details: error?.message || String(error)
        }, 502, origin);
      }
    }

    // ==========================================
    // VINTED : API.SH PRIORITAIRE + REEFAPI SECOURS
    // ==========================================

    if (url.pathname === "/vinted-search") {
      const requestedBrandIds = (
        url.searchParams.get("brand_ids") || "295656,15436642"
      )
        .split(",")
        .map(id => id.trim())
        .filter(id => ["295656", "15436642"].includes(id));

      const brandIds = requestedBrandIds.length
        ? requestedBrandIds
        : ["295656", "15436642"];

      let apishError = null;

      // 1. Tentative API.SH
      try {
        const result = await searchVintedApiSh(
          q,
          brandIds,
          queryWords,
          env
        );

        return json(result, 200, origin);

      } catch (error) {
        apishError = error?.message || String(error);
      }

      // 2. API.SH indisponible : tentative ReefAPI
      try {
        const result = await searchVintedReefApi(
          q,
          brandIds,
          queryWords,
          env,
          apishError
        );

        return json(result, 200, origin);

      } catch (error) {
        return json({
          error: "API.SH et ReefAPI sont indisponibles.",
          apish_error: apishError,
          reefapi_error: error?.message || String(error)
        }, 502, origin);
      }
    }

    // ==========================================
    // LEBONCOIN : API.SH PRIORITAIRE + REEFAPI SECOURS
    // ==========================================

    let apishError = null;

    // 1. API.SH reste le fournisseur prioritaire.
    if (env.APISH_API_KEY) {
      try {
        const apiUrl = new URL(
          "https://api.api.sh/leboncoin/v1/search"
        );

        apiUrl.searchParams.set("q", q);
        apiUrl.searchParams.set("sort", "relevance");
        apiUrl.searchParams.set("page", "1");
        apiUrl.searchParams.set("raw", "0");

        const upstream = await fetch(apiUrl.toString(), {
          headers: {
            "x-api-key": env.APISH_API_KEY,
            "Accept": "application/json"
          },
          signal: AbortSignal.timeout(30000)
        });

        const bodyText = await upstream.text();
        let body;

        try {
          body = JSON.parse(bodyText);
        } catch {
          body = { error: bodyText.slice(0, 500) };
        }

        if (!upstream.ok || body?.success === false) {
          apishError =
            body?.error?.message ||
            body?.error ||
            body?.message ||
            `HTTP ${upstream.status}`;
        } else {
          const ads = Array.isArray(body.ads) ? body.ads : [];

          const filteredAds = ads
            .filter(ad => {
              if (
                String(ad.status || "active").toLowerCase() !== "active"
              ) {
                return false;
              }

              return !hasExcludedCondition(
                ad.title,
                ad.body,
                ad.description
              );
            })
            .map(ad => ({
              id: ad.id,
              title: ad.title || "Annonce Leboncoin",
              description: ad.body || ad.description || "",
              price: Number(
                ad.price ??
                (
                  ad.price_cents != null
                    ? ad.price_cents / 100
                    : NaN
                )
              ),
              currency: String(ad.currency || "EUR").toUpperCase(),
              url: ad.url || "",
              city: ad.city || "",
              published_at: ad.published_at || "",
              status: ad.status || "active"
            }))
            .filter(ad =>
              Number.isFinite(ad.price) &&
              ad.price > 0
            );

          return json({
            query: body.query || q,
            total: filteredAds.length,
            raw_count: ads.length,
            excluded_count: ads.length - filteredAds.length,
            page: Number(body.page || 1),
            next_page: body.next_page ?? null,
            credits_used: body.credits_used ?? null,
            cached: body.cached ?? null,
            excluded_terms: EXCLUDED_TERMS,
            ads: filteredAds,
            provider: "apish",
            fallback_used: false
          }, 200, origin);
        }
      } catch (error) {
        apishError = error?.message || String(error);
      }
    } else {
      apishError = "Clé APISH_API_KEY absente dans Cloudflare.";
    }

    // 2. API.SH est indisponible (crédits épuisés, erreur HTTP ou réseau) :
    //    bascule automatique vers ReefAPI.
    if (!env.REEFAPI_API_KEY) {
      return json({
        error: "API.SH et ReefAPI sont indisponibles.",
        apish_error: apishError,
        reefapi_error: "Clé REEFAPI_API_KEY absente dans Cloudflare."
      }, 502, origin);
    }

    try {
      const reefResponse = await fetch(
        "https://api.reefapi.com/leboncoin/v1/search",
        {
          method: "POST",
          headers: {
            "x-api-key": env.REEFAPI_API_KEY,
            "Content-Type": "application/json",
            "Accept": "application/json"
          },
          body: JSON.stringify({
            query: q,
            sort: "relevance",
            page: 1,
            limit: 100,
            include_sponsored: false,
            include_pii: false
          }),
          signal: AbortSignal.timeout(60000)
        }
      );

      const reefText = await reefResponse.text();
      let reefBody;

      try {
        reefBody = JSON.parse(reefText);
      } catch {
        reefBody = { error: reefText.slice(0, 500) };
      }

      if (
        !reefResponse.ok ||
        reefBody?.ok === false ||
        reefBody?.success === false ||
        reefBody?.error
      ) {
        const reefError =
          reefBody?.error?.message ||
          reefBody?.error ||
          reefBody?.message ||
          `HTTP ${reefResponse.status}`;

        return json({
          error: "API.SH et ReefAPI sont indisponibles.",
          apish_error: apishError,
          reefapi_error: reefError,
          upstreamStatus: reefResponse.status
        }, 502, origin);
      }

      const reefAds = Array.isArray(reefBody?.data?.listings)
        ? reefBody.data.listings
        : Array.isArray(reefBody?.data?.results)
          ? reefBody.data.results
          : [];

      const filteredAds = reefAds
        .filter(ad => {
          if (
            String(ad.status || "active").toLowerCase() !== "active"
          ) {
            return false;
          }

          return !hasExcludedCondition(
            ad.title,
            ad.description,
            ad.body,
            ad.condition
          );
        })
        .map(ad => ({
          id: ad.ad_id ?? ad.id ?? "",
          title: ad.title || ad.subject || "Annonce Leboncoin",
          description: ad.description || ad.body || "",
          price: Number(ad.price),
          currency: String(ad.currency || "EUR").toUpperCase(),
          url: ad.url || ad.listing_url || "",
          city: ad.location?.city || ad.city || "",
          published_at: ad.published_at || ad.created_at || "",
          status: ad.status || "active"
        }))
        .filter(ad =>
          ad.id !== "" &&
          Number.isFinite(ad.price) &&
          ad.price > 0
        );

      return json({
        query: q,
        total: filteredAds.length,
        raw_count: reefAds.length,
        excluded_count: reefAds.length - filteredAds.length,
        page: Number(reefBody?.data?.page || 1),
        next_page: reefBody?.data?.next_page_token ?? null,
        credits_used: reefBody?.meta?.credits_used ?? null,
        cached: reefBody?.meta?.cache_hit ?? null,
        excluded_terms: EXCLUDED_TERMS,
        ads: filteredAds,
        provider: "reefapi",
        fallback_used: true,
        apish_error: apishError
      }, 200, origin);

    } catch (error) {
      return json({
        error: "API.SH et ReefAPI sont indisponibles.",
        apish_error: apishError,
        reefapi_error: error?.message || String(error)
      }, 502, origin);
    }
  }
};
