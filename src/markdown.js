// What the server needs from a script's Markdown: its title and length (see SPEC.md).

export function scriptMeta(markdown) {
    const head = markdown.replace(/\r\n/g, '\n').split('\n').slice(0, 12).join('\n');
    return {
        title: head.match(/^# (.+)$/m)?.[1].trim() ?? null,
        length: head.match(/\*\*Length:\*\* (.+)$/m)?.[1].trim() ?? null,
    };
}

// "Structs & Enums" becomes "structs-and-enums", and "01-structs.md" becomes "structs".
export function slugify(text) {
    return String(text)
        .replace(/\.md$/i, '')
        .replace(/^\d+-/, '')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 191);
}
