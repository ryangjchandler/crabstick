#!/usr/bin/env node
// Crabstick: a local teleprompter for recording scripts. Usage: crabstick <scripts folder>
// Serves the page on http://127.0.0.1:4545 (or $CRABSTICK_PORT). POST /next, /back, /first,
// /bigger or /smaller to drive every open page; see INSTALL.md for the Zed keybindings.

import { createServer } from 'node:http';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const folder = process.argv[2];
if (!folder || !existsSync(folder) || !statSync(folder).isDirectory()) {
    console.error('Usage: crabstick <scripts folder>');
    process.exit(1);
}

const scripts = realpathSync(folder);
const publicDir = join(dirname(fileURLToPath(import.meta.url)), 'public');
const port = Number(process.env.CRABSTICK_PORT ?? 4545);
const actions = ['next', 'back', 'first', 'bigger', 'smaller'];
const pages = new Set();

// Group labels and order from the folder's README.md (see SPEC.md): a link to a subfolder's
// README.md is named by its link text, and a link to a script by the "## " heading above it.
function readmeLabels() {
    const readme = join(scripts, 'README.md');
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

function listScripts() {
    const labels = readmeLabels();
    const order = [...labels.keys()];
    const groups = new Map();

    for (const path of readdirSync(scripts, { recursive: true })) {
        if (extname(path) !== '.md' || basename(path) === 'README.md') continue;
        const relativePath = path.split(sep).join('/');
        const group = dirname(relativePath);
        const head = readFileSync(join(scripts, path), 'utf8').split('\n').slice(0, 12).join('\n');

        if (!groups.has(group)) {
            const name = basename(group === '.' ? scripts : group).replace(/^\d+-/, '').replace(/-/g, ' ');
            groups.set(group, {
                folder: group,
                label: labels.get(group) ?? name.replace(/\b\w/g, (c) => c.toUpperCase()),
                scripts: [],
            });
        }
        groups.get(group).scripts.push({
            path: relativePath,
            title: head.match(/^# (.+)$/m)?.[1].trim() ?? basename(path, '.md'),
            length: head.match(/\*\*Length:\*\* (.+)$/m)?.[1].trim() ?? null,
        });
    }

    const rank = (group) => (order.includes(group.folder) ? order.indexOf(group.folder) : Infinity);
    return [...groups.values()]
        .sort((a, b) => rank(a) - rank(b) || a.folder.localeCompare(b.folder))
        .map((group) => ({ ...group, scripts: group.scripts.sort((a, b) => a.path.localeCompare(b.path)) }));
}

// Only Markdown files inside the scripts folder, after resolving symlinks and "..".
function scriptFile(path) {
    try {
        const file = realpathSync(join(scripts, path ?? ''));
        return !relative(scripts, file).startsWith('..') && file !== scripts && extname(file) === '.md' ? file : null;
    } catch {
        return null;
    }
}

function send(response, status, body, type = 'application/json') {
    response.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' });
    response.end(type === 'application/json' ? JSON.stringify(body) : body);
}

const assets = { '/': 'index.html', '/crabstick.css': 'crabstick.css', '/crabstick.js': 'crabstick.js' };
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };

createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const action = url.pathname.slice(1);

    if (actions.includes(action)) {
        if (request.method !== 'POST') return send(response, 405, { error: 'Use POST' });
        for (const page of pages) page.write(`data: ${action}\n\n`);
        return send(response, 200, { action, pages: pages.size });
    }

    // Each open page listens here, so a press reaches it straight away.
    if (url.pathname === '/api/events') {
        response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
        response.write(': connected\n\n');
        pages.add(response);
        request.on('close', () => pages.delete(response));
        return;
    }

    if (url.pathname === '/api/scripts') return send(response, 200, listScripts());

    if (url.pathname === '/api/script') {
        const file = scriptFile(url.searchParams.get('path'));
        return file ? send(response, 200, readFileSync(file, 'utf8'), 'text/markdown') : send(response, 404, { error: 'Script not found' });
    }

    const asset = assets[url.pathname];
    if (asset) return send(response, 200, readFileSync(join(publicDir, asset), 'utf8'), types[extname(asset)]);

    send(response, 404, { error: 'Not found' });
}).listen(port, '127.0.0.1', () => {
    console.log(`Crabstick is reading ${scripts}`);
    console.log(`Open http://127.0.0.1:${port}`);
});
