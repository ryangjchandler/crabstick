#!/usr/bin/env node
// Crabstick: a teleprompter for recording coding screencasts, driven from your editor.
// Run with no arguments for the usage. INSTALL.md covers local mode and HOSTING.md hosted mode.

import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { passwordAuth } from './src/auth.js';
import { databaseConfigured, openDatabase } from './src/db.js';
import { folderStore } from './src/folder.js';
import { mcpServer } from './src/mcp.js';

const root = dirname(fileURLToPath(import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const usage = `Usage:
  crabstick <folder>          Read the scripts in a folder, on this machine only
  crabstick                   Hosted mode: read scripts from MySQL, behind CRABSTICK_PASSWORD
  crabstick token             Create the token for the MCP server and editor keys, replacing the old one
  crabstick import <folder> <project name>
                              Copy a folder's scripts into one project in MySQL, one module per subfolder
  crabstick migrate           Create the MySQL tables, which hosted mode also does when it starts`;

const [command, ...rest] = process.argv.slice(2);
const isFolder = (path) => Boolean(path) && existsSync(path) && statSync(path).isDirectory();
const fail = (message) => {
    console.error(message);
    process.exit(1);
};

if (['help', '-h', '--help'].includes(command)) {
    console.log(usage);
    process.exit(0);
}

if (['token', 'import', 'migrate'].includes(command)) {
    if (!databaseConfigured()) fail('Set DATABASE_URL, or DB_HOST and the other DB_ variables, to use the database.');
    if (command === 'import' && (!isFolder(rest[0]) || !rest[1])) fail('Usage: crabstick import <folder> <project name>');
    const db = await openDatabase();
    try {
        await db.migrate();
        if (command === 'migrate') console.log('The tables are ready.');
        if (command === 'token') {
            console.log(await db.createToken());
            console.error('This is the only time Crabstick shows this token, and any older token stops working.');
        }
        if (command === 'import') {
            const result = await db.importFolder(rest[0], rest.slice(1).join(' '));
            console.log(`Project ${result.project}:`);
            for (const group of result.groups) console.log(`  ${group.module ?? '(no module)'}: ${group.scripts} scripts, ${group.attachments} attachments`);
        }
    } finally {
        await db.close();
    }
    process.exit(0);
}

const hosted = !command;
if (command && !isFolder(command)) fail(usage);
if (hosted && !databaseConfigured()) fail(usage);
if (hosted && !process.env.CRABSTICK_PASSWORD) fail('Set CRABSTICK_PASSWORD before starting hosted mode.');

const db = hosted ? await openDatabase() : null;
if (db) await db.migrate();
const store = hosted ? db.store : folderStore(command);
const auth = hosted ? passwordAuth(process.env.CRABSTICK_PASSWORD) : null;
const mcp = hosted ? mcpServer(db, { version, spec: readFileSync(join(root, 'SPEC.md'), 'utf8') }) : null;

const actions = ['next', 'back', 'first', 'bigger', 'smaller'];
const pages = new Set();
const assets = { '/crabstick.css': 'crabstick.css', '/crabstick.js': 'crabstick.js', '/logo.svg': 'logo.svg' };
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const file = (name) => readFileSync(join(root, 'public', name), 'utf8');

function send(response, status, body, type = 'application/json', headers = {}) {
    response.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', ...headers });
    response.end(type === 'application/json' ? JSON.stringify(body) : body);
}

const redirect = (response, location, headers = {}) => {
    response.writeHead(303, { Location: location, 'Cache-Control': 'no-store', ...headers });
    response.end();
};

function readBody(request, limit = 2_000_000) {
    return new Promise((resolve, reject) => {
        let body = '';
        request.setEncoding('utf8');
        request.on('data', (chunk) => {
            body += chunk;
            if (body.length > limit) reject(Object.assign(new Error('Too large'), { status: 413 }));
        });
        request.on('end', () => resolve(body));
        request.on('error', reject);
    });
}

const bearer = (request) => request.headers.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];

async function handle(request, response) {
    const url = new URL(request.url, 'http://localhost');
    const path = url.pathname;
    const action = path.slice(1);

    if (path === '/up') return send(response, 200, { ok: true });
    if (assets[path]) return send(response, 200, file(assets[path]), types[extname(path)]);

    if (hosted && path === '/login') {
        if (request.method !== 'POST') return send(response, 200, file('login.html').replace('<!--error-->', url.searchParams.has('wrong') ? '<p class="wrong">That isn’t the password.</p>' : ''), 'text/html');
        const password = new URLSearchParams(await readBody(request, 10_000)).get('password');
        if (!auth.checkPassword(password)) {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return redirect(response, '/login?wrong');
        }
        return redirect(response, '/', { 'Set-Cookie': auth.sessionCookie(request.headers['x-forwarded-proto'] === 'https') });
    }

    if (hosted && path === '/logout') return redirect(response, '/login', { 'Set-Cookie': auth.clearCookie() });

    if (hosted && path === '/mcp') {
        if (!(await db.checkToken(bearer(request)))) return send(response, 401, { error: 'Send the token from `crabstick token` as a Bearer token.' }, 'application/json', { 'WWW-Authenticate': 'Bearer' });
        if (request.method !== 'POST') return send(response, 405, { error: 'This MCP server only takes POST.' }, 'application/json', { Allow: 'POST' });
        let message;
        try {
            message = JSON.parse(await readBody(request));
        } catch {
            return send(response, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'The body isn’t JSON.' } });
        }
        const reply = await mcp(message);
        if (!reply) {
            response.writeHead(202);
            return response.end();
        }
        return send(response, 200, reply);
    }

    // Hosted mode lets in a signed-in browser, or an editor key with the token.
    const allowed = !hosted
        || auth.hasSession(request)
        || (actions.includes(action) && (await db.checkToken(bearer(request))));
    if (!allowed) return path === '/' ? redirect(response, '/login') : send(response, 401, { error: 'Sign in first.' });

    if (actions.includes(action)) {
        if (request.method !== 'POST') return send(response, 405, { error: 'Use POST' });
        for (const page of pages) page.write(`data: ${action}\n\n`);
        return send(response, 200, { action, pages: pages.size });
    }

    // Each open page listens here, so a press reaches it straight away.
    if (path === '/api/events') {
        response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        response.write(': connected\n\n');
        pages.add(response);
        request.on('close', () => pages.delete(response));
        return;
    }

    if (path === '/api/scripts') return send(response, 200, await store.groups());

    if (path === '/api/script') {
        const markdown = await store.read(url.searchParams.get('path'));
        return markdown === null ? send(response, 404, { error: 'Script not found' }) : send(response, 200, markdown, 'text/markdown');
    }

    if (path === '/api/attachments') {
        const attachments = await store.attachments(url.searchParams.get('path'));
        return attachments === null ? send(response, 404, { error: 'Script not found' }) : send(response, 200, attachments);
    }

    if (path === '/') return send(response, 200, file('index.html'), 'text/html');

    send(response, 404, { error: 'Not found' });
}

// Proxies close quiet connections, so the event streams get a comment every 25 seconds.
setInterval(() => pages.forEach((page) => page.write(': ping\n\n')), 25_000).unref();

const server = createServer((request, response) => {
    handle(request, response).catch((error) => {
        console.error(error);
        if (!response.headersSent) send(response, error.status ?? 500, { error: error.status ? error.message : 'Something went wrong' });
        else response.end();
    });
});

// Hosted mode listens on every interface on $PORT, as Laravel Cloud expects; local mode only on this machine.
const port = Number((hosted ? process.env.PORT : null) ?? process.env.CRABSTICK_PORT ?? 4545);
const listening = () => {
    console.log(hosted ? 'Crabstick is reading scripts from MySQL' : `Crabstick is reading ${store.description}`);
    console.log(hosted ? `Listening on port ${port}` : `Open http://127.0.0.1:${port}`);
};
if (hosted) server.listen(port, listening);
else server.listen(port, '127.0.0.1', listening);
