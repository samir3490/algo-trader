/** Place a Dhan order via the Contabo static-IP proxy (required from Vercel). */

export function isDhanProxyConfigured(): boolean {
  return Boolean(
    process.env.DHAN_PROXY_URL?.trim() &&
      (process.env.DHAN_PROXY_SECRET || process.env.ZERODHA_PROXY_SECRET)?.trim()
  );
}

function proxyConfig(): { url: string; secret: string } {
  const url = process.env.DHAN_PROXY_URL?.trim();
  const secret = (
    process.env.DHAN_PROXY_SECRET || process.env.ZERODHA_PROXY_SECRET
  )?.trim();
  if (!url || !secret) {
    throw new Error(
      "Dhan order proxy not configured. Set DHAN_PROXY_URL and DHAN_PROXY_SECRET (or ZERODHA_PROXY_SECRET)."
    );
  }
  return { url, secret };
}

export async function placeOrderViaDhanProxy(input: {
  clientId: string;
  accessToken: string;
  order: Record<string, unknown>;
}): Promise<{ ok: boolean; orderId?: string; message?: string; data?: unknown }> {
  const { url, secret } = proxyConfig();

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Proxy-Secret": secret,
    },
    body: JSON.stringify({
      action: "place_order",
      clientId: input.clientId,
      accessToken: input.accessToken,
      order: input.order,
    }),
  });

  const text = await res.text();
  let data: any;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(
      `Dhan proxy returned invalid response (HTTP ${res.status}): ${text.slice(0, 200)}`
    );
  }

  if (!res.ok || data?.ok === false) {
    return {
      ok: false,
      message:
        data?.message ||
        data?.error ||
        data?.data?.errorMessage ||
        `Dhan proxy error (HTTP ${res.status})`,
      data,
    };
  }

  const orderId = String(
    data?.orderId || data?.data?.orderId || data?.data?.data?.orderId || ""
  ).trim();

  return {
    ok: true,
    orderId: orderId || undefined,
    message: data?.message,
    data,
  };
}
