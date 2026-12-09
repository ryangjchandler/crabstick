const app = document.getElementById('app');
const bar = document.querySelector('.bar');
const store = {
    get: (key, fallback) => JSON.parse(localStorage.getItem(`crabstick:${key}`) ?? 'null') ?? fallback,
    set: (key, value) => localStorage.setItem(`crabstick:${key}`, JSON.stringify(value)),
};

let script = null; // { path, beats: [elements] }
let beat = 0;

// Hosted mode answers 401 once the session runs out, so go back to the password page.
async function api(url) {
    const response = await fetch(url);
    if (response.status === 401) location.href = '/login';
    return response;
}

// Markdown -------------------------------------------------------------------

const escape = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function inline(text) {
    return text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').split(/(`[^`]+`)/).map((part) => {
        if (/^`[^`]+`$/.test(part)) return `<code>${escape(part.slice(1, -1))}</code>`;
        return escape(part)
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/(^|[^*\w])\*([^*]+)\*/g, '$1<em>$2</em>');
    }).join('');
}

// Splits a script into its title, header fields and blocks: narration, directions and code.
function parse(markdown) {
    const lines = markdown.replace(/\r\n/g, '\n').split('\n');
    const result = { title: '', header: {}, blocks: [] };
    let paragraph = [];

    const flush = () => {
        if (!paragraph.length) return;
        const text = paragraph.join('\n');
        paragraph = [];
        const direction = text.match(/^\*\*\[([\s\S]+?)\]\*\*\s*([\s\S]*)$/);
        if (!direction) return result.blocks.push({ type: 'say', text });
        const verb = direction[1].match(/^[A-Z]{2,}(?: [A-Z]{2,})*\b/)?.[0] ?? null;
        result.blocks.push({
            type: 'direction',
            verb,
            detail: verb ? direction[1].slice(verb.length).replace(/^[\s,:]+/, '') : direction[1],
            after: direction[2],
        });
    };

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const fence = line.match(/^```(\S*)/);
        if (fence) {
            flush();
            const code = [];
            while (++i < lines.length && !lines[i].startsWith('```')) code.push(lines[i]);
            result.blocks.push({ type: 'code', lang: fence[1] || 'text', lines: code });
        } else if (!result.title && line.startsWith('# ')) {
            result.title = line.slice(2).trim();
        } else if (!result.blocks.length && line.startsWith('>')) {
            const field = line.match(/^>\s*\*\*(.+?):\*\*\s*(.*)$/);
            if (field) result.header[field[1]] = field[2];
        } else if (line.trim() === '') {
            flush();
        } else {
            paragraph.push(line);
        }
    }
    flush();

    return result;
}

// A beat runs up to and including the next code block, the code he types or the output of a run,
// so one press means "typed it" or "ran it".
function toBeats(blocks) {
    const beats = [[]];
    for (const block of blocks) {
        beats.at(-1).push(block);
        if (block.type === 'code') beats.push([]);
    }
    return beats.filter((blocks) => blocks.length);
}

// Rendering ------------------------------------------------------------------

const verbKinds = {
    TYPE: 'type', CREATE: 'type', COPY: 'type', CUT: 'edit',
    CHANGE: 'edit', REPLACE: 'edit', MOVE: 'edit', DELETE: 'delete', SELECT: 'delete',
    RUN: 'run',
    OUTPUT: 'show', SHOW: 'show', HIGHLIGHT: 'show', HOVER: 'show',
    SCREEN: 'screen', SWITCH: 'screen', BACK: 'screen',
};

function renderCode(block) {
    const typed = block.lang !== 'text';
    const lines = block.lines.map((line, index) => {
        if (line.trim() === '') {
            return `<div class="line blank">${index === 0 ? 'blank line first' : 'blank line'}</div>`;
        }
        const indent = line.match(/^ */)[0].length;
        return `<div class="line" style="--indent: ${indent}">${escape(line.slice(indent))}</div>`;
    }).join('');

    return typed
        ? `<figure class="code"><figcaption>${escape(block.lang)}</figcaption><pre>${lines}</pre></figure>`
        : `<figure class="output"><figcaption>reference, not read out</figcaption><pre>${lines}</pre></figure>`;
}

function renderBlock(block) {
    if (block.type === 'say') return `<p class="say">${inline(block.text)}</p>`;
    if (block.type === 'code') return renderCode(block);
    const kind = block.verb ? verbKinds[block.verb.split(' ')[0]] ?? 'screen' : 'note';
    return `<div class="direction ${kind}">`
        + (block.verb ? `<span class="verb">${escape(block.verb)}</span>` : '')
        + (block.detail ? `<span class="detail">${inline(block.detail)}</span>` : '')
        + (block.after ? `<span class="after">${inline(block.after)}</span>` : '')
        + `</div>`;
}

function renderHeader(header) {
    return `<section class="setup">`
        + ['Length', 'Project', 'Code', 'Before recording']
            .filter((key) => header[key])
            .map((key) => `<p><span class="key">${key}</span> ${inline(header[key])}</p>`)
            .join('')
        + `</section>`;
}

async function showScript(path) {
    const query = encodeURIComponent(path);
    const [response, files] = await Promise.all([api(`/api/script?path=${query}`), api(`/api/attachments?path=${query}`)]);
    if (!response.ok) return showPicker(`Couldn't open ${path}.`);
    const parsed = parse(await response.text());
    script = { path, beats: toBeats(parsed.blocks), attachments: files.ok ? await files.json() : [] };
    store.set('last', path);

    document.title = `${parsed.title} · Crabstick`;
    document.body.className = 'reading';
    bar.querySelector('.title').textContent = parsed.title;
    app.innerHTML = renderHeader(parsed.header)
        + script.beats.map((blocks, index) => `<section class="beat" data-beat="${index}">${blocks.map(renderBlock).join('')}</section>`).join('')
        + `<p class="end">End of script</p>`;

    if (script.attachments.length) showAttachment(store.get(`file:${path}`, null));
    setPanel(store.get('panel', true));
    setBeat(store.get(`beat:${path}`, 0), 'instant');
}

// Attachments ----------------------------------------------------------------

// A script's attachments, such as the finished example code, sit in a panel beside it for reference.
const panel = document.querySelector('.attachments');
const codeToggle = bar.querySelector('.code-toggle');

const languages = {
    rs: 'rust', php: 'php', js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'js', tsx: 'js', json: 'js',
    sh: 'sh', bash: 'sh', zsh: 'sh', toml: 'toml', yaml: 'toml', yml: 'toml',
};
const words = (list) => new Set(list.split(' '));
const keywords = {
    rust: words('as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while'),
    php: words('abstract and array as break case catch class clone const continue declare default do echo else elseif empty enum extends false final finally fn for foreach function global if implements include instanceof interface isset list match namespace new null or private protected public readonly require require_once return static switch throw trait true try unset use var while yield'),
    js: words('as async await break case catch class const continue default delete do else export extends false finally for from function if import in instanceof interface let new null of return static super switch this throw true try type typeof undefined var void while yield'),
    sh: words('case do done elif else esac export fi for function if in local return then until while'),
    toml: words('true false'),
};
const rustTypes = words('bool char str i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64');

// Each rule is tried at every position in order; the first that matches there wins.
function rulesFor(lang) {
    const rules = [];
    if (['rust', 'php', 'js'].includes(lang)) rules.push(['comment', /\/\/.*|\/\*[\s\S]*?\*\//y]);
    if (['php', 'sh', 'toml'].includes(lang)) rules.push(['comment', /#(?!\[).*/y]);
    if (lang === 'rust') rules.push(['meta', /#!?\[[^\]\n]*\]/y], ['string', /b?r(#*)"[\s\S]*?"\1/y]);
    if (lang === 'toml') rules.push(['keyword', /\[\[?[^\]\n]+\]\]?/y, { lineStart: true }]);
    rules.push(['string', /b?"(?:\\[\s\S]|[^"\\])*"/y]);
    if (lang === 'rust') rules.push(['string', /b?'(?:\\(?:x[\da-fA-F]{2}|u\{[\da-fA-F]+\}|.)|[^'\\\n])'/y], ['type', /'[A-Za-z_]\w*/y]);
    else rules.push(['string', /'(?:\\[\s\S]|[^'\\])*'/y]);
    if (lang === 'js') rules.push(['string', /`(?:\\[\s\S]|[^`\\])*`/y]);
    if (['php', 'sh'].includes(lang)) rules.push(['variable', /\$\{?\w+\}?/y]);
    rules.push(['number', /(?:0x[\da-fA-F_]+|0b[01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)(?:[a-z]\w*)?/y]);
    rules.push(['word', /[A-Za-z_]\w*/y]);
    return rules;
}

function classifyWord(word, lang, next) {
    if (keywords[lang]?.has(word)) return 'keyword';
    if (lang === 'rust' && next.startsWith('!')) return 'macro';
    if (lang === 'rust' && rustTypes.has(word)) return 'type';
    if (!['rust', 'php', 'js'].includes(lang)) return '';
    if (/^\s*\(/.test(next)) return 'function';
    return /^[A-Z]/.test(word) ? 'type' : '';
}

// Returns the file as lines of HTML, with spans for each highlighted token.
function highlight(code, lang) {
    const tokens = [];
    const rules = lang ? rulesFor(lang) : [];
    let plain = '';
    for (let at = 0; at < code.length;) {
        let found = null;
        for (const [kind, pattern, options] of rules) {
            if (options?.lineStart && at > 0 && code[at - 1] !== '\n') continue;
            pattern.lastIndex = at;
            const match = pattern.exec(code);
            if (match) {
                found = [kind, match[0]];
                break;
            }
        }
        if (!found) {
            plain += code[at++];
            continue;
        }
        if (found[0] === 'word') found[0] = classifyWord(found[1], lang, code.slice(at + found[1].length, at + found[1].length + 3));
        if (plain) tokens.push(['', plain]);
        plain = '';
        tokens.push(found);
        at += found[1].length;
    }
    if (plain) tokens.push(['', plain]);

    const lines = [''];
    for (const [kind, text] of tokens) {
        text.split('\n').forEach((part, index) => {
            if (index) lines.push('');
            if (part) lines[lines.length - 1] += kind ? `<span class="${kind}">${escape(part)}</span>` : escape(part);
        });
    }
    if (lines.length > 1 && lines.at(-1) === '') lines.pop();
    return lines;
}

function showAttachment(name) {
    const files = script.attachments;
    const file = files.find((item) => item.name === name) ?? files[0];
    store.set(`file:${script.path}`, file.name);
    const lang = languages[file.name.split('.').pop().toLowerCase()] ?? '';
    panel.innerHTML = `<nav>`
        + files.map((item) => `<button type="button" data-file="${escape(item.name)}"${item === file ? ' class="active"' : ''}>${escape(item.name)}</button>`).join('')
        + `<button type="button" class="close" title="Hide the code (c)">Hide</button></nav>`
        + `<pre class="source">${highlight(file.content.replace(/\r\n/g, '\n'), lang).map((line) => `<div class="row">${line}</div>`).join('')}</pre>`;
}

// Opening or closing the panel moves the text, so the current beat is put back in place.
function setPanel(open) {
    const has = Boolean(script?.attachments.length);
    codeToggle.hidden = !has;
    codeToggle.classList.toggle('on', has && open);
    panel.hidden = !(has && open);
    document.body.classList.toggle('with-code', has && open);
}

function togglePanel() {
    if (!script?.attachments.length) return;
    store.set('panel', panel.hidden);
    setPanel(panel.hidden);
    setBeat(beat, 'instant');
}

codeToggle.addEventListener('click', togglePanel);
panel.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.classList.contains('close')) return togglePanel();
    showAttachment(button.dataset.file);
});

function setBeat(index, behavior = 'smooth') {
    if (!script) return;
    beat = Math.max(0, Math.min(index, script.beats.length - 1));
    store.set(`beat:${script.path}`, beat);

    app.querySelectorAll('.beat').forEach((section, i) => {
        section.classList.toggle('done', i < beat);
        section.classList.toggle('current', i === beat);
    });
    bar.querySelector('.count').textContent = `${beat + 1} / ${script.beats.length}`;
    bar.querySelector('.progress div').style.width = `${((beat + 1) / script.beats.length) * 100}%`;

    const section = app.querySelector(`[data-beat="${beat}"]`);
    scrollToY(beat === 0 ? 0 : section.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.14, behavior);
}

// Where the page is scrolling to, so quick presses during a smooth scroll measure from where it will land.
let scrollTarget = null;
function scrollToY(top, behavior = 'smooth') {
    scrollTarget = Math.max(0, Math.min(top, document.documentElement.scrollHeight - window.innerHeight));
    window.scrollTo({ top: scrollTarget, behavior });
}
window.addEventListener('scrollend', () => { scrollTarget = null; });
window.addEventListener('wheel', () => { scrollTarget = null; }, { passive: true });

async function showPicker(message = '') {
    script = null;
    setPanel(false);
    document.title = 'Crabstick';
    document.body.className = 'picking';
    bar.querySelector('.title').textContent = 'Pick a script';
    bar.querySelector('.count').textContent = '';

    const groups = await (await api('/api/scripts')).json();
    const last = store.get('last', null);

    // Hosted mode tags each group (a module) with its project; a folder's groups have no project.
    const projects = [];
    for (const group of groups) {
        if (!projects.length || projects.at(-1).name !== group.project) projects.push({ name: group.project, groups: [] });
        projects.at(-1).groups.push(group);
    }
    const renderGroup = (project, group) => `<section class="group">${group.label ? `<h2>${escape(group.label)}</h2>` : ''}<ol>`
        + group.scripts.map((item) => {
            const saved = store.get(`beat:${item.path}`, 0);
            return `<li data-search="${escape(`${project ?? ''} ${group.label} ${item.title}`.toLowerCase())}">`
                + `<a href="#/${encodeURI(item.path)}"${item.path === last ? ' class="last"' : ''}>${escape(item.title)}</a>`
                + `<span class="meta">${escape((item.length ?? '').replace(/^about /, ''))}${saved ? ` · at beat ${saved + 1}` : ''}</span></li>`;
        }).join('')
        + `</ol></section>`;

    app.innerHTML = (message ? `<p class="message">${escape(message)}</p>` : '')
        + `<input class="filter" type="search" placeholder="Filter scripts" autofocus>`
        + projects.map((project) => `<section class="project">`
            + (project.name ? `<h1>${escape(project.name)}</h1>` : '')
            + `<div class="groups">${project.groups.map((group) => renderGroup(project.name, group)).join('')}</div>`
            + `</section>`).join('');

    const filter = app.querySelector('.filter');
    filter.addEventListener('input', () => {
        const words = filter.value.toLowerCase().split(/\s+/).filter(Boolean);
        app.querySelectorAll('li').forEach((li) => { li.hidden = !words.every((word) => li.dataset.search.includes(word)); });
        app.querySelectorAll('.group, .project').forEach((section) => { section.hidden = !section.querySelector('li:not([hidden])'); });
    });
    filter.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') app.querySelector('li:not([hidden]) a')?.click();
    });
    window.scrollTo(0, 0);
}

function route() {
    const path = decodeURI(location.hash.replace(/^#\/?/, ''));
    path ? showScript(path) : showPicker();
}

// Controls -------------------------------------------------------------------

function setFontSize(size) {
    size = Math.max(14, Math.min(size, 64));
    store.set('fontSize', size);
    document.documentElement.style.setProperty('--size', `${size}px`);
}

function run(action) {
    if (action === 'bigger') return setFontSize(store.get('fontSize', 28) + 2);
    if (action === 'smaller') return setFontSize(store.get('fontSize', 28) - 2);
    if (!script) return;
    if (action === 'first') return setBeat(0);

    // A beat taller than the window scrolls through before moving on.
    const y = scrollTarget ?? window.scrollY;
    const rect = app.querySelector(`[data-beat="${beat}"]`).getBoundingClientRect();
    const top = rect.top + window.scrollY - y;
    const bottom = rect.bottom + window.scrollY - y;
    const step = window.innerHeight * 0.6;
    if (action === 'next' && bottom > window.innerHeight - 40) return scrollToY(y + step);
    if (action === 'back' && top < window.innerHeight * 0.14 - 10) return scrollToY(y + Math.max(-step, top - window.innerHeight * 0.14));
    setBeat(action === 'next' ? beat + 1 : beat - 1);
}

const keys = {
    ArrowRight: 'next', ArrowDown: 'next', PageDown: 'next', ' ': 'next', j: 'next',
    ArrowLeft: 'back', ArrowUp: 'back', PageUp: 'back', k: 'back',
    Home: 'first', '=': 'bigger', '+': 'bigger', '-': 'smaller',
};

document.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.target.matches('input')) return;
    if (event.key === 'Escape' && script) return (location.hash = '#/');
    if (event.key === 'c') return togglePanel();
    if (!keys[event.key]) return;
    event.preventDefault();
    run(keys[event.key]);
});

app.addEventListener('click', (event) => {
    const section = event.target.closest('.beat');
    if (section && script) setBeat(Number(section.dataset.beat));
});

// Presses from the editor arrive through the server as events, so the editor keeps focus.
function link(state, title) {
    const dot = bar.querySelector('.link');
    dot.className = `link ${state}`;
    dot.title = title;
}

const events = new EventSource('/api/events');
events.onopen = () => link('up', 'Remote control: connected');
events.onerror = () => link('down', 'Remote control: the server isn’t running');
events.onmessage = (event) => run(event.data);

setFontSize(store.get('fontSize', 28));
window.addEventListener('hashchange', route);
route();
