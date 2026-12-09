// Hosted storage in MySQL: projects, each with many modules and scripts, where a script sits in one of
// its project's modules or directly in the project, plus the token for the MCP server and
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
    `CREATE TABLE IF NOT EXISTS modules (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        project_id BIGINT UNSIGNED NOT NULL,
        slug VARCHAR(191) NOT NULL,
        name VARCHAR(255) NOT NULL,
        position INT NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY modules_project_slug (project_id, slug),
        CONSTRAINT modules_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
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
    `CREATE TABLE IF NOT EXISTS attachments (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        script_id BIGINT UNSIGNED NOT NULL,
        name VARCHAR(191) NOT NULL,
        content MEDIUMTEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY attachments_script_name (script_id, name),
        CONSTRAINT attachments_script FOREIGN KEY (script_id) REFERENCES scripts (id) ON DELETE CASCADE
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

// A file name, such as "structs.rs" or "src/main.rs". Its extension picks the highlighting.
function attachmentName(value) {
    if (value.length > 191 || /[\n\r\t]/.test(value) || value.trim() !== value) {
        throw new UserError('name must be a file name of up to 191 characters on one line, such as "structs.rs" or "src/main.rs".');
    }
    return value;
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

    async function findModule(project, moduleSlug) {
        const [row] = await query('SELECT * FROM modules WHERE project_id = ? AND slug = ?', [project.id, moduleSlug]);
        if (!row) throw new UserError(`There's no module "${moduleSlug}" in "${project.slug}". list_modules shows them.`);
        return row;
    }

    // A script's module: undefined leaves it unchanged, an empty string takes the script out of its module.
    async function moduleFor(project, args) {
        if (args.module === undefined || args.module === null) return undefined;
        if (args.module === '') return null;
        return (await findModule(project, text(args, 'module'))).id;
    }

    const nextPosition = async (sql, params) => ((await query(sql, params))[0].position ?? 0) + 1;

    const db = {
        close: () => pool.end(),

        async migrate() {
            for (const statement of schema) await query(statement);
            // Databases created before modules existed get the column here too, so there's one path for both.
            const [{ count }] = await query(`SELECT COUNT(*) AS count FROM information_schema.columns
                WHERE table_schema = DATABASE() AND table_name = 'scripts' AND column_name = 'module_id'`);
            if (!count) {
                await query(`ALTER TABLE scripts ADD COLUMN module_id BIGINT UNSIGNED NULL AFTER project_id,
                    ADD CONSTRAINT scripts_module FOREIGN KEY (module_id) REFERENCES modules (id) ON DELETE SET NULL`);
            }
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

        // The page reads each module as a group, with its project's name, the same shape as a folder of
        // scripts. A project's scripts outside any module come first, in a group with no label.
        store: {
            async groups() {
                const projects = await query('SELECT id, slug, name FROM projects ORDER BY position, slug');
                const modules = await query('SELECT id, project_id, slug, name FROM modules ORDER BY position, slug');
                const scripts = await query('SELECT project_id, module_id, slug, title, length FROM scripts ORDER BY position, slug');
                return projects.flatMap((project) => [{ id: null, slug: null, name: '' }, ...modules.filter((module) => module.project_id === project.id)]
                    .map((module) => ({
                        folder: module.slug ? `${project.slug}/${module.slug}` : project.slug,
                        project: project.name,
                        label: module.name,
                        scripts: scripts
                            .filter((script) => script.project_id === project.id && script.module_id === module.id)
                            .map((script) => ({ path: `${project.slug}/${script.slug}`, title: script.title, length: script.length })),
                    }))
                    .filter((group) => group.scripts.length));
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
            async attachments(path) {
                const [projectSlug, scriptSlug, ...rest] = String(path ?? '').split('/');
                if (!projectSlug || !scriptSlug || rest.length) return null;
                const [script] = await query(
                    'SELECT s.id FROM scripts s JOIN projects p ON p.id = s.project_id WHERE p.slug = ? AND s.slug = ?',
                    [projectSlug, scriptSlug],
                );
                return script ? query('SELECT name, content FROM attachments WHERE script_id = ? ORDER BY id', [script.id]) : null;
            },
        },

        async listProjects() {
            return query(`SELECT p.slug, p.name, p.position,
                    (SELECT COUNT(*) FROM modules m WHERE m.project_id = p.id) AS modules,
                    (SELECT COUNT(*) FROM scripts s WHERE s.project_id = p.id) AS scripts, p.updated_at
                FROM projects p ORDER BY p.position, p.slug`);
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

        async listModules(args) {
            const project = await findProject(text(args, 'project'));
            return query(`SELECT m.slug, m.name, m.position, COUNT(s.id) AS scripts, m.updated_at
                FROM modules m LEFT JOIN scripts s ON s.module_id = m.id
                WHERE m.project_id = ? GROUP BY m.id ORDER BY m.position, m.slug`, [project.id]);
        },

        async createModule(args) {
            const project = await findProject(text(args, 'project'));
            const name = text(args, 'name');
            const moduleSlug = slug(text(args, 'slug', { required: false }) ?? slugify(name));
            const at = position(args) ?? (await nextPosition('SELECT MAX(position) AS position FROM modules WHERE project_id = ?', [project.id]));
            await write(
                'INSERT INTO modules (project_id, slug, name, position) VALUES (?, ?, ?, ?)',
                [project.id, moduleSlug, name, at],
                `"${project.slug}" already has a module called "${moduleSlug}".`,
            );
            return { project: project.slug, slug: moduleSlug, name, position: at };
        },

        async updateModule(args) {
            const project = await findProject(text(args, 'project'));
            const module = await findModule(project, text(args, 'module'));
            const changes = {
                name: text(args, 'name', { required: false }) ?? module.name,
                slug: slug(text(args, 'slug', { required: false }) ?? module.slug),
                position: position(args) ?? module.position,
            };
            await write(
                'UPDATE modules SET name = ?, slug = ?, position = ? WHERE id = ?',
                [changes.name, changes.slug, changes.position, module.id],
                `"${project.slug}" already has a module called "${changes.slug}".`,
            );
            return { project: project.slug, ...changes };
        },

        // The module's scripts stay in the project, outside any module.
        async deleteModule(args) {
            const project = await findProject(text(args, 'project'));
            const module = await findModule(project, text(args, 'module'));
            const [{ count }] = await query('SELECT COUNT(*) AS count FROM scripts WHERE module_id = ?', [module.id]);
            await query('DELETE FROM modules WHERE id = ?', [module.id]);
            return { deleted: `${project.slug}/${module.slug}`, scripts_kept_in_project: count };
        },

        // Ordered as the page shows them: scripts outside any module first, then each module in order.
        async listScripts(args) {
            const project = await findProject(text(args, 'project'));
            const filter = args.module ? (await findModule(project, text(args, 'module'))).id : undefined;
            return query(`SELECT s.slug, s.title, m.slug AS module, s.length, s.position,
                    (SELECT COUNT(*) FROM attachments a WHERE a.script_id = s.id) AS attachments, s.updated_at
                FROM scripts s LEFT JOIN modules m ON m.id = s.module_id
                WHERE s.project_id = ?${filter ? ' AND s.module_id = ?' : ''}
                ORDER BY m.id IS NOT NULL, m.position, m.slug, s.position, s.slug`, filter ? [project.id, filter] : [project.id]);
        },

        async getScript(args) {
            const { script } = await findScript(text(args, 'project'), text(args, 'script'));
            return script.content;
        },

        async createScript(args) {
            const project = await findProject(text(args, 'project'));
            const moduleId = (await moduleFor(project, args)) ?? null;
            const content = text(args, 'content');
            const { title, length } = meta(content);
            const scriptSlug = slug(text(args, 'slug', { required: false }) ?? slugify(title));
            const at = position(args) ?? (await nextPosition(
                'SELECT MAX(position) AS position FROM scripts WHERE project_id = ? AND module_id <=> ?', [project.id, moduleId],
            ));
            await write(
                'INSERT INTO scripts (project_id, module_id, slug, title, length, position, content) VALUES (?, ?, ?, ?, ?, ?, ?)',
                [project.id, moduleId, scriptSlug, title, length, at, content],
                `"${project.slug}" already has a script called "${scriptSlug}". Pass another slug, or use update_script.`,
            );
            return { project: project.slug, module: args.module || null, slug: scriptSlug, title, length, position: at };
        },

        async updateScript(args) {
            const { project, script } = await findScript(text(args, 'project'), text(args, 'script'));
            const content = text(args, 'content', { required: false }) ?? script.content;
            const { title, length } = meta(content);
            const target = args.move_to_project ? await findProject(text(args, 'move_to_project')) : project;
            const moved = target.id !== project.id;
            // Modules belong to one project, so a moved script leaves its module unless it names one there.
            const requested = await moduleFor(target, args);
            const moduleId = requested !== undefined ? requested : moved ? null : script.module_id;
            const scriptSlug = slug(text(args, 'slug', { required: false }) ?? script.slug);
            const at = position(args) ?? (!moved && moduleId === script.module_id
                ? script.position
                : await nextPosition('SELECT MAX(position) AS position FROM scripts WHERE project_id = ? AND module_id <=> ?', [target.id, moduleId]));
            await write(
                'UPDATE scripts SET project_id = ?, module_id = ?, slug = ?, title = ?, length = ?, position = ?, content = ? WHERE id = ?',
                [target.id, moduleId, scriptSlug, title, length, at, content, script.id],
                `"${target.slug}" already has a script called "${scriptSlug}".`,
            );
            const [module] = moduleId ? await query('SELECT slug FROM modules WHERE id = ?', [moduleId]) : [];
            return { project: target.slug, module: module?.slug ?? null, slug: scriptSlug, title, length, position: at };
        },

        async deleteScript(args) {
            const { project, script } = await findScript(text(args, 'project'), text(args, 'script'));
            await query('DELETE FROM scripts WHERE id = ?', [script.id]);
            return { deleted: `${project.slug}/${script.slug}` };
        },

        async listAttachments(args) {
            const { script } = await findScript(text(args, 'project'), text(args, 'script'));
            return query(`SELECT name, CHAR_LENGTH(TRIM(TRAILING '\\n' FROM content)) - CHAR_LENGTH(REPLACE(TRIM(TRAILING '\\n' FROM content), '\\n', '')) + 1 AS \`lines\`, updated_at
                FROM attachments WHERE script_id = ? ORDER BY id`, [script.id]);
        },

        async getAttachment(args) {
            const { project, script } = await findScript(text(args, 'project'), text(args, 'script'));
            const name = text(args, 'name');
            const [row] = await query('SELECT content FROM attachments WHERE script_id = ? AND name = ?', [script.id, name]);
            if (!row) throw new UserError(`"${project.slug}/${script.slug}" has no attachment called "${name}". list_attachments shows them.`);
            return row.content;
        },

        // Creates the attachment, or replaces the one with the same name.
        async saveAttachment(args) {
            const { project, script } = await findScript(text(args, 'project'), text(args, 'script'));
            const name = attachmentName(text(args, 'name'));
            const content = text(args, 'content');
            await query(
                'INSERT INTO attachments (script_id, name, content) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE content = VALUES(content)',
                [script.id, name, content],
            );
            return { project: project.slug, script: script.slug, name, lines: content.replace(/\n$/, '').split('\n').length };
        },

        async deleteAttachment(args) {
            const { project, script } = await findScript(text(args, 'project'), text(args, 'script'));
            const name = text(args, 'name');
            const result = await query('DELETE FROM attachments WHERE script_id = ? AND name = ?', [script.id, name]);
            if (!result.affectedRows) throw new UserError(`"${project.slug}/${script.slug}" has no attachment called "${name}". list_attachments shows them.`);
            return { deleted: `${project.slug}/${script.slug}/${name}` };
        },

        // Copies a folder into one project: each subfolder group becomes a module, in the folder's order,
        // and scripts at the top of the folder sit outside any module. The files a script's Code field
        // links to become its attachments. Modules, scripts and attachments with the same slugs or names
        // are updated, so importing again refreshes them.
        async importFolder(folder, name) {
            const source = folderStore(folder);
            const projectSlug = slug(slugify(name));
            await query(
                'INSERT INTO projects (slug, name, position) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name)',
                [projectSlug, name, await nextPosition('SELECT MAX(position) AS position FROM projects')],
            );
            const project = await findProject(projectSlug);
            const groups = await source.groups();

            // A script's slug is its file name; a file name used in two folders gets its folder in front.
            const uses = new Map();
            for (const group of groups) {
                for (const item of group.scripts) {
                    const base = slugify(item.path.split('/').pop());
                    uses.set(base, (uses.get(base) ?? 0) + 1);
                }
            }

            const summary = [];
            for (const [index, group] of groups.entries()) {
                let moduleId = null;
                let attachments = 0;
                if (group.folder !== '.') {
                    const moduleSlug = slugify(group.folder.split('/').pop());
                    await query(
                        'INSERT INTO modules (project_id, slug, name, position) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name), position = VALUES(position)',
                        [project.id, moduleSlug, group.label, index + 1],
                    );
                    moduleId = (await findModule(project, moduleSlug)).id;
                }
                for (const [scriptIndex, item] of group.scripts.entries()) {
                    const base = slugify(item.path.split('/').pop());
                    const scriptSlug = uses.get(base) > 1 && group.folder !== '.' ? slugify(`${group.folder.split('/').pop()}-${base}`) : base;
                    const content = await source.read(item.path);
                    const found = scriptMeta(content);
                    await query(
                        `INSERT INTO scripts (project_id, module_id, slug, title, length, position, content) VALUES (?, ?, ?, ?, ?, ?, ?)
                        ON DUPLICATE KEY UPDATE module_id = VALUES(module_id), title = VALUES(title), length = VALUES(length),
                            position = VALUES(position), content = VALUES(content)`,
                        [project.id, moduleId, scriptSlug, found.title ?? item.title, found.length, scriptIndex + 1, content],
                    );
                    const [script] = await query('SELECT id FROM scripts WHERE project_id = ? AND slug = ?', [project.id, scriptSlug]);
                    for (const file of await source.attachments(item.path)) {
                        await query(
                            'INSERT INTO attachments (script_id, name, content) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE content = VALUES(content)',
                            [script.id, file.name, file.content],
                        );
                        attachments++;
                    }
                }
                summary.push({ module: group.folder === '.' ? null : group.label, scripts: group.scripts.length, attachments });
            }
            return { project: projectSlug, groups: summary };
        },
    };

    return db;
}
