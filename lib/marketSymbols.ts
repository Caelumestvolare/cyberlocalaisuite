const SYMBOL_RE = /^[A-Z0-9.^=-]{1,16}$/;
const CRYPTO_PAIR_RE = /^[A-Z0-9]+-(?:USD|USDT|USDC|EUR|BTC|ETH)$/;

export function isStockSymbol(value: string): boolean {
  const symbol = value.trim().toUpperCase();
  return SYMBOL_RE.test(symbol) && !CRYPTO_PAIR_RE.test(symbol);
}
