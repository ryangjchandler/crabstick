// Scripts read from a folder of Markdown files: local mode, and the source for `crabstick import`.
// SPEC.md describes how groups are named and ordered.

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';

import { codeLinks, scriptMeta } from './markdown.js';

// Group labels and order from the folder's README.md: a link to a subfolder's README.md is named
// by its link text, and a link to a script by the "## " heading above it.
function readmeLabels(root) {
    const readme = join(root, 'README.md');
    const labels = new Map();
    if (!existsSync(readme)) return labels;

    let heading = null;
    for (const match of readFileSync(readme, 'utf8').matchAll(/^## (?:\d+\. )?(.+)$|\[([^\]]+)\]\(([^)\s]+\.md)\)/gm)) {
        if (match[1]) {
            heading = match[1].trim();
            continue;
        }
        const group = dirname(match[3]);
        const label = basename(match[3]) === 'README.md' ? match[2].replace(/`/g, '') : heading;
        if (group === '.' || group.startsWith('..') || /^[a-z]+:/i.test(match[3]) || !label || labels.has(group)) continue;
        labels.set(group, label);
    }
    return labels;
}

export function folderStore(folder) {
    const root = realpathSync(folder);

    function groups() {
        const labels = readmeLabels(root);
        const order = [...labels.keys()];
        const groups = new Map();

        for (const path of readdirSync(root, { recursive: true })) {
            if (extname(path) !== '.md' || basename(path) === 'README.md') continue;
            const relativePath = path.split(sep).join('/');
            const group = dirname(relativePath);

            if (!groups.has(group)) {
                const name = basename(group === '.' ? root : group).replace(/^\d+-/, '').replace(/-/g, ' ');
                groups.set(group, {
                    folder: group,
                    label: labels.get(group) ?? name.replace(/\b\w/g, (c) => c.toUpperCase()),
                    scripts: [],
                });
            }
            const meta = scriptMeta(readFileSync(join(root, path), 'utf8'));
            groups.get(group).scripts.push({ path: relativePath, title: meta.title ?? basename(path, '.md'), length: meta.length });
        }

        const rank = (group) => (order.includes(group.folder) ? order.indexOf(group.folder) : Infinity);
        return [...groups.values()]
            .sort((a, b) => rank(a) - rank(b) || a.folder.localeCompare(b.folder))
            .map((group) => ({ ...group, scripts: group.scripts.sort((a, b) => a.path.localeCompare(b.path)) }));
    }

    // Only Markdown files inside the folder, after resolving symlinks and "..".
    function read(path) {
        try {
            const file = realpathSync(join(root, path ?? ''));
            const inside = !relative(root, file).startsWith('..') && file !== root && extname(file) === '.md';
            return inside ? readFileSync(file, 'utf8') : null;
        } catch {
            return null;
        }
    }

    // The files the script's Code field links to, even outside the folder, since the script names them.
    function attachments(path) {
        const markdown = read(path);
        if (markdown === null) return null;
        return linkedFiles(realpathSync(join(root, path)), markdown);
    }

    return { description: root, groups: async () => groups(), read: async (path) => read(path), attachments: async (path) => attachments(path) };
}

// A script's attachments: each file its Code field links to that exists, named by its file name.
function linkedFiles(scriptFile, markdown) {
    return codeLinks(markdown).flatMap((target) => {
        const file = resolve(dirname(scriptFile), target);
        try {
            if (!statSync(file).isFile() || statSync(file).size > 1_000_000) return [];
            return [{ name: basename(file), content: readFileSync(file, 'utf8') }];
        } catch {
            return [];
        }
    });
}
