// Names in NFT metadata are written by whoever made the item. Before we show one, strip
// characters that can hide text or flip its direction (8-AI review, part 12).

/** A metadata name as plain text: no control, invisible or text-direction characters, at most 60 characters. */
export function plainLabel(name: string): string {
    return name.replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '').trim().slice(0, 60);
}
