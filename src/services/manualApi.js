const base =
  (import.meta.env.VITE_API_URL || "http://localhost:5000/api")
    .trim()
    .replace(/\/+$/, "") + "/admin/manual-fulfilment";

// Never retry an unconfirmed write. Both screens must read the current
// assignment again before another action on this line.
export async function manualRequest(token, path, signal, body, method) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  else signal?.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(cancel, 30000);
  try {
    const res = await fetch(base + path, {
      method: method || (body ? "PATCH" : "GET"),
      headers: {
        Authorization: "Bearer " + token,
        ...(body && { "Content-Type": "application/json" }),
      },
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      throw Object.assign(new Error(
        data?.message ||
        "Could not verify the latest order details. Refresh the list.",
      ), { status: res.status });
    }
    return data;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", cancel);
  }
}
