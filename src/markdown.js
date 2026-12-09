// What the server needs from a script's Markdown: its title and length (see SPEC.md).

export function scriptMeta(markdown) {
    const head = markdown.replace(/\r\n/g, '\n').split('\n').slice(0, 12).join('\n');
    return {
        title: head.match(/^# (.+)$/m)?.[1].trim() ?? null,
        length: head.match(/\*\*Length:\*\* (.+)$/m)?.[1].trim() ?? null,
    };
}

// The files a script's "Code" header field links to, as relative paths, such as "../examples/structs.rs".
// They're the script's attachments in local mode, and `crabstick import` copies them in.
export function codeLinks(markdown) {
    const lines = markdown.replace(/\r\n/g, '\n').split('\n');
    const field = lines.slice(0, 12).find((line) => /^>\s*\*\*Code:\*\*/.test(line)) ?? '';
    return [...field.matchAll(/\]\(([^)\s]+)\)/g)]
        .map((match) => {
            const target = match[1].replace(/[?#].*$/, '');
            try {
                return decodeURI(target);
            } catch {
                return target;
            }
        })
        .filter((target) => target && !/^[a-z][a-z0-9+.-]*:/i.test(target) && !target.startsWith('/'));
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
