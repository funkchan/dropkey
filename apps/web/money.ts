const unit = 10_000_000n;
const max = (1n << 127n) - 1n;

export function quote(input: string, count: string) {
  if (!/^[0-9]{1,32}(\.[0-9]{1,7})?$/.test(input) || !/^[1-9]\d{0,9}$/.test(count)) return null;
  const [whole, fraction = ""] = input.split(".");
  const amount = BigInt(whole) * unit + BigInt(fraction.padEnd(7, "0"));
  const slots = BigInt(count);
  const total = amount * slots;
  if (!amount || slots > 0xffff_ffffn || total > max) return null;
  return { amount, slots, total };
}

export function display(value: bigint) {
  const decimals = (value % unit).toString().padStart(7, "0").replace(/0+$/, "");
  return (value / unit).toLocaleString("en-US") + "." + decimals.padEnd(2, "0");
}
