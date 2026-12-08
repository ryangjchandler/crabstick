// Hosted storage in MySQL: projects, each with many scripts, plus the token for the MCP server and
// editor keys. Connects with DATABASE_URL, or the DB_HOST, DB_PORT, DB_DATABASE, DB_USERNAME and
// DB_PASSWORD variables Laravel Cloud sets for an attached database.

import { createHash, randomBytes } from 'node:crypto';

import { folderStore } from './folder.js';
import { scriptMeta, slugify } from './markdown.js';

// Mistakes in a request, shown to the caller as they are.
export class UserError extends Error {}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const hash = (token) => createHash('sha256').update(token).digest('hex');

const schema = [
    `CREATE TABLE IF NOT EXISTS projects (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        slug VARCHAR(191) NOT NULL UNIQUE,
        name VARCHAR(255) NOT NULL,
        position INT NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS scripts (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        project_id BIGINT UNSIGNED NOT NULL,
        slug VARCHAR(191) NOT NULL,
        title VARCHAR(255) NOT NULL,
        length VARCHAR(255) NULL,
        position INT NOT NULL DEFAULT 0,
        content MEDIUMTEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY scripts_project_slug (project_id, slug),
        CONSTRAINT scripts_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS tokens (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        token_hash CHAR(64) NOT NULL UNIQUE,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_used_at TIMESTAMP NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

export function databaseConfigured() {
    return Boolean(process.env.DATABASE_URL || process.env.DB_HOST);
}

function text(args, key, { required = true } = {}) {
    const value = args[key];
    if (value === undefined || value === null || value === '') {
        if (required) throw new UserError(`${key} is required.`);
        return undefined;
    }
    if (typeof value !== 'string') throw new UserError(`${key} must be a string.`);
    return value;
}

function slug(value) {
    if (!SLUG.test(value)) {
        throw new UserError(`"${value}" isn't a valid slug. Use lowercase letters, numbers and single dashes, such as "custom-data-structures".`);
    }
    return value;
}

function position(args) {
    if (args.position === undefined || args.position === null) return undefined;
    if (!Number.isInteger(args.position)) throw new UserError('position must be a whole number.');
    return args.position;
}

function meta(content) {
    if (!content.trim()) throw new UserError('content must be the script\'s Markdown.');
    const found = scriptMeta(content);
    if (!found.title) throw new UserError('The script needs a "# Title" line in its first 12 lines; see the script format.');
    return found;
}

export async function openDatabase() {
    const { default: mysql } = await import('mysql2/promise');
    const options = { connectionLimit: 5, charset: 'utf8mb4', dateStrings: true };
    const pool = process.env.DATABASE_URL
        ? mysql.createPool({ uri: process.env.DATABASE_URL, ...options })
        : mysql.createPool({
            host: process.env.DB_HOST,
            port: Number(process.env.DB_PORT ?? 3306),
            user: process.env.DB_USERNAME,
            password: process.env.DB_PASSWORD ?? '',
            database: process.env.DB_DATABASE,
            ...options,
        });

    const query = async (sql, params = []) => (await pool.query(sql, params))[0];

    // Turns a duplicate slug into a readable error.
    async function write(sql, params, duplicate) {
        try {
            return await query(sql, params);
        } catch (error) {
            if (error.code === 'ER_DUP_ENTRY') throw new UserError(duplicate);
            throw error;
        }
    }

    async function findProject(projectSlug) {
        const [row] = await query('SELECT * FROM projects WHERE slug = ?', [projectSlug]);
        if (!row) throw new UserError(`There's no project "${projectSlug}". list_projects shows them.`);
        return row;
    }

    async function findScript(projectSlug, scriptSlug) {
        const project = await findProject(projectSlug);
        const [row] = await query('SELECT * FROM scripts WHERE project_id = ? AND slug = ?', [project.id, scriptSlug]);
        if (!row) throw new UserError(`There's no script "${scriptSlug}" in "${projectSlug}". list_scripts shows them.`);
        return { project, script: row };
    }

    const nextPosition = async (sql, params) => ((await query(sql, params))[0].position ?? 0) + 1;

    const db = {
        close: () => pool.end(),

        async migrate() {
            for (const statement of schema) await query(statement);
        },

        // A new token replaces the old one, so only the latest works.
        async createToken() {
            const token = `crabstick_${randomBytes(24).toString('base64url')}`;
            await query('DELETE FROM tokens');
            await query('INSERT INTO tokens (token_hash) VALUES (?)', [hash(token)]);
            return token;
        },

        async checkToken(token) {
            if (!token) return false;
            const result = await query('UPDATE tokens SET last_used_at = CURRENT_TIMESTAMP WHERE token_hash = ?', [hash(token)]);
            return result.affectedRows > 0;
        },

        // The page reads projects as groups, the same shape as a folder of scripts.
        store: {
            async groups() {
                const projects = await query('SELECT id, slug, name FROM projects ORDER BY position, slug');
                const scripts = await query('SELECT project_id, slug, title, length FROM scripts ORDER BY position, slug');
                return projects
                    .map((project) => ({
                        folder: project.slug,
                        label: project.name,
                        scripts: scripts
                            .filter((script) => script.project_id === project.id)
                            .map((script) => ({ path: `${project.slug}/${script.slug}`, title: script.title, length: script.length })),
                    }))
                    .filter((group) => group.scripts.length);
            },
            async read(path) {
                const [projectSlug, scriptSlug, ...rest] = String(path ?? '').split('/');
                if (!projectSlug || !scriptSlug || rest.length) return null;
                const [row] = await query(
                    'SELECT s.content FROM scripts s JOIN projects p ON p.id = s.project_id WHERE p.slug = ? AND s.slug = ?',
                    [projectSlug, scriptSlug],
                );
                return row?.content ?? null;
            },
        },

        async listProjects() {
            return query(`SELECT p.slug, p.name, p.position, COUNT(s.id) AS scripts, p.updated_at
                FROM projects p LEFT JOIN scripts s ON s.project_id = p.id
                GROUP BY p.id ORDER BY p.position, p.slug`);
        },

        async createProject(args) {
            const name = text(args, 'name');
            const projectSlug = slug(text(args, 'slug', { required: false }) ?? slugify(name));
            const at = position(args) ?? (await nextPosition('SELECT MAX(position) AS position FROM projects'));
            await write('INSERT INTO projects (slug, name, position) VALUES (?, ?, ?)', [projectSlug, name, at], `A project called "${projectSlug}" already exists.`);
            return { slug: projectSlug, name, position: at };
        },

        async updateProject(args) {
            const project = await findProject(text(args, 'project'));
            const changes = {
                name: text(args, 'name', { required: false }) ?? project.name,
                slug: slug(text(args, 'slug', { required: false }) ?? project.slug),
                position: position(args) ?? project.position,
            };
            await write('UPDATE projects SET name = ?, slug = ?, position = ? WHERE id = ?', [changes.name, changes.slug, changes.position, project.id], `A project called "${changes.slug}" already exists.`);
            return changes;
        },

        async deleteProject(args) {
            const project = await findProject(text(args, 'project'));
            const [{ count }] = await query('SELECT COUNT(*) AS count FROM scripts WHERE project_id = ?', [project.id]);
            await query('DELETE FROM projects WHERE id = ?', [project.id]);
            return { deleted: project.slug, scripts_deleted: count };
        },

        async listScripts(args) {
            const project = await findProject(text(args, 'project'));
            return query('SELECT slug, title, length, position, updated_at FROM scripts WHERE project_id = ? ORDER BY position, slug', [project.id]);
        },

        async getScript(args) {
            const { script } = await findScript(text(args, 'project'), text(args, 'script'));
            return script.content;
        },

        async createScript(args) {
            const project = await findProject(text(args, 'project'));
            const content = text(args, 'content');
            const { title, length } = meta(content);
            const scriptSlug = slug(text(args, 'slug', { required: false }) ?? slugify(title));
            const at = position(args) ?? (await nextPosition('SELECT MAX(position) AS position FROM scripts WHERE project_id = ?', [project.id]));
            await write(
                'INSERT INTO scripts (project_id, slug, title, length, position, content) VALUES (?, ?, ?, ?, ?, ?)',
                [project.id, scriptSlug, title, length, at, content],
                `"${project.slug}" already has a script called "${scriptSlug}". Pass another slug, or use update_script.`,
            );
            return { project: project.slug, slug: scriptSlug, title, length, position: at };
        },

        async updateScript(args) {
            const { project, script } = await findScript(text(args, 'project'), text(args, 'script'));
            const content = text(args, 'content', { required: false }) ?? script.content;
            const { title, length } = meta(content);
            const target = args.move_to_project ? await findProject(text(args, 'move_to_project')) : project;
            const scriptSlug = slug(text(args, 'slug', { required: false }) ?? script.slug);
            const at = position(args) ?? (target.id === project.id
                ? script.position
                : await nextPosition('SELECT MAX(position) AS position FROM scripts WHERE project_id = ?', [target.id]));
            await write(
                'UPDATE scripts SET project_id = ?, slug = ?, title = ?, length = ?, position = ?, content = ? WHERE id = ?',
                [target.id, scriptSlug, title, length, at, content, script.id],
                `"${target.slug}" already has a script called "${scriptSlug}".`,
            );
            return { project: target.slug, slug: scriptSlug, title, length, position: at };
        },

        async deleteScript(args) {
            const { project, script } = await findScript(text(args, 'project'), text(args, 'script'));
            await query('DELETE FROM scripts WHERE id = ?', [script.id]);
            return { deleted: `${project.slug}/${script.slug}` };
        },

        // Copies a folder into the database: each group becomes a project, in the folder's order.
        // Projects and scripts with the same slugs are updated, so importing again refreshes them.
        async importFolder(folder) {
            const source = folderStore(folder);
            const summary = [];
            const groups = await source.groups();
            for (const [index, group] of groups.entries()) {
                const projectSlug = slugify(group.folder === '.' ? source.description.split(/[\\/]/).pop() : group.folder.split('/').pop());
                await query(
                    'INSERT INTO projects (slug, name, position) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name), position = VALUES(position)',
                    [projectSlug, group.label, index + 1],
                );
                const project = await findProject(projectSlug);
                for (const [scriptIndex, item] of group.scripts.entries()) {
                    const content = await source.read(item.path);
                    const found = scriptMeta(content);
                    await query(
                        `INSERT INTO scripts (project_id, slug, title, length, position, content) VALUES (?, ?, ?, ?, ?, ?)
                        ON DUPLICATE KEY UPDATE title = VALUES(title), length = VALUES(length), position = VALUES(position), content = VALUES(content)`,
                        [project.id, slugify(item.path.split('/').pop()), found.title ?? item.title, found.length, scriptIndex + 1, content],
                    );
                }
                summary.push({ project: projectSlug, name: group.label, scripts: group.scripts.length });
            }
            return summary;
        },
    };

    return db;
}
