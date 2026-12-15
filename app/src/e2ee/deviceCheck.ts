// Small checks for the Devices sheet (whole-system review, part 23). Kept apart so tests can run them.

/** A short piece of the device's key, so two devices with the same name can still be told apart. */
export const keyId = (signPk: string) => signPk.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase();

/** The person TYPES the code the new device shows; the Devices sheet never shows it first. Two waiting
 *  requests with the same code are refused (someone may have made a copy whose code matches). */
export function approveCheck(join: { code: string }, typed: string, joins: { code: string }[]): 'ok' | 'wrong' | 'twin' {
    if (joins.filter((j) => j.code === join.code).length > 1) return 'twin';
    return /^\d{6}$/.test(join.code) && typed.replace(/\D/g, '') === join.code ? 'ok' : 'wrong';
}
