export function gatewayKeyFrom(headers: Headers): string | undefined {
  const apiKey = headers.get("x-api-key");
  if (apiKey !== null) return apiKey;
  const authorization = headers.get("authorization");
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  return match?.[1];
}
