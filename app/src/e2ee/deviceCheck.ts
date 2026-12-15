// Small checks for the Devices sheet (whole-system review part 23, merged into PR 97). Kept apart so tests can run them.

/** The person TYPES the code the new device shows; the Devices sheet never shows it first. Two ready requests
 *  with the same code are refused (someone may have made a copy whose code matches). */
export function approveCheck(join: { code: string | null }, typed: string, joins: { code: string | null }[]): 'ok' | 'wrong' | 'twin' {
    if (!join.code || !/^\d{6}$/.test(join.code)) return 'wrong';
    if (joins.filter((j) => j.code === join.code).length > 1) return 'twin';
    return typed.replace(/\D/g, '') === join.code ? 'ok' : 'wrong';
}
