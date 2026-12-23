/** Stop (cave) numbers as the player sees them: Roman numerals (user, 2026-12-22). Level data and the network keep Arabic numbers. */
export function toRoman(n: number): string {
  let out = '';
  for (const [v, s] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as const)
    while (n >= v) { out += s; n -= v; }
  return out;
}
