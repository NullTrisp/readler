export async function withTimeoutSignal<Value>(
  operation: (signal: AbortSignal) => Promise<Value>,
  timeoutMs = 20_000,
): Promise<Value> {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => {
      controller.abort();
      reject(new Error('Drive cover request timed out.'));
    }, timeoutMs);
  });
  try {
    return await Promise.race([operation(controller.signal), timedOut]);
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
}
