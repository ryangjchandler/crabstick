// A stateless MCP server over Streamable HTTP: each POST to /mcp carries one JSON-RPC message and
// gets one JSON reply. The tools manage the projects and scripts stored in MySQL.

import { UserError } from './db.js';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const string = (description) => ({ type: 'string', description });
const projectArg = string('The project\'s slug, from list_projects.');
const scriptArg = string('The script\'s slug, from list_scripts.');
const positionArg = { type: 'integer', description: 'Sort key: lower comes first, and equal positions sort by slug.' };
const slugArg = string('Lowercase letters, numbers and single dashes. Defaults to one made from the name or title.');
const contentArg = string('The whole script as Markdown, starting with a "# Title" line. Read the crabstick://spec resource for the format.');

function tools(db) {
    return [
        {
            name: 'list_projects',
            description: 'Lists every project, in the order the teleprompter shows them, with how many scripts each has.',
            inputSchema: { type: 'object', properties: {} },
            annotations: { readOnlyHint: true },
            run: () => db.listProjects(),
        },
        {
            name: 'create_project',
            description: 'Creates a project, a named group of scripts such as a course module. It goes last unless you give a position.',
            inputSchema: { type: 'object', properties: { name: string('Shown as the group heading, such as "Custom Data Structures".'), slug: slugArg, position: positionArg }, required: ['name'] },
            run: (args) => db.createProject(args),
        },
        {
            name: 'update_project',
            description: 'Renames a project, changes its slug, or moves it in the list. Only the fields you pass change.',
            inputSchema: { type: 'object', properties: { project: projectArg, name: string('The new name.'), slug: string('The new slug. Changes the address of every script in it.'), position: positionArg }, required: ['project'] },
            annotations: { idempotentHint: true },
            run: (args) => db.updateProject(args),
        },
        {
            name: 'delete_project',
            description: 'Deletes a project and every script in it. This can\'t be undone.',
            inputSchema: { type: 'object', properties: { project: projectArg }, required: ['project'] },
            annotations: { destructiveHint: true },
            run: (args) => db.deleteProject(args),
        },
        {
            name: 'list_scripts',
            description: 'Lists a project\'s scripts in order, with their titles and lengths but not their content.',
            inputSchema: { type: 'object', properties: { project: projectArg }, required: ['project'] },
            annotations: { readOnlyHint: true },
            run: (args) => db.listScripts(args),
        },
        {
            name: 'get_script',
            description: 'Returns a script\'s Markdown.',
            inputSchema: { type: 'object', properties: { project: projectArg, script: scriptArg }, required: ['project', 'script'] },
            annotations: { readOnlyHint: true },
            run: (args) => db.getScript(args),
        },
        {
            name: 'create_script',
            description: 'Adds a script to a project. Its title and length come from the Markdown. It goes last unless you give a position.',
            inputSchema: { type: 'object', properties: { project: projectArg, content: contentArg, slug: slugArg, position: positionArg }, required: ['project', 'content'] },
            run: (args) => db.createScript(args),
        },
        {
            name: 'update_script',
            description: 'Replaces a script\'s Markdown, renames its slug, moves it in its project, or moves it to another project. Only the fields you pass change.',
            inputSchema: {
                type: 'object',
                properties: {
                    project: projectArg,
                    script: scriptArg,
                    content: contentArg,
                    slug: string('The new slug.'),
                    position: positionArg,
                    move_to_project: string('Another project\'s slug, to move the script there. It goes last unless you give a position.'),
                },
                required: ['project', 'script'],
            },
            annotations: { idempotentHint: true },
            run: (args) => db.updateScript(args),
        },
        {
            name: 'delete_script',
            description: 'Deletes a script. This can\'t be undone.',
            inputSchema: { type: 'object', properties: { project: projectArg, script: scriptArg }, required: ['project', 'script'] },
            annotations: { destructiveHint: true },
            run: (args) => db.deleteScript(args),
        },
    ];
}

export function mcpServer(db, { version, spec }) {
    const list = tools(db);
    const result = (id, value) => ({ jsonrpc: '2.0', id, result: value });
    const error = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

    // Returns the reply, or null for a notification, which gets none.
    return async function handle(message) {
        if (!message || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0') {
            return error(null, -32600, 'Send one JSON-RPC 2.0 message per request.');
        }
        const { id, method, params = {} } = message;
        if (id === undefined) return null;

        switch (method) {
            case 'initialize':
                return result(id, {
                    protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
                    capabilities: { tools: {}, resources: {} },
                    serverInfo: { name: 'crabstick', title: 'Crabstick', version },
                    instructions: 'Crabstick is a teleprompter for recording coding screencasts. It stores scripts in projects. Read the crabstick://spec resource before writing a script.',
                });
            case 'ping':
                return result(id, {});
            case 'tools/list':
                return result(id, { tools: list.map(({ run, ...tool }) => tool) });
            case 'tools/call': {
                const tool = list.find((item) => item.name === params.name);
                if (!tool) return error(id, -32602, `Unknown tool: ${params.name}`);
                try {
                    const data = await tool.run(params.arguments ?? {});
                    return result(id, { content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }] });
                } catch (failure) {
                    if (failure instanceof UserError) return result(id, { content: [{ type: 'text', text: failure.message }], isError: true });
                    throw failure;
                }
            }
            case 'resources/list':
                return result(id, { resources: [{ uri: 'crabstick://spec', name: 'spec', title: 'Script format', description: 'How Crabstick reads a script\'s Markdown.', mimeType: 'text/markdown' }] });
            case 'resources/read':
                if (params.uri !== 'crabstick://spec') return error(id, -32002, `Unknown resource: ${params.uri}`);
                return result(id, { contents: [{ uri: 'crabstick://spec', mimeType: 'text/markdown', text: spec }] });
            default:
                return error(id, -32601, `Unknown method: ${method}`);
        }
    };
}
