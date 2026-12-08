<?php

// Crabstick: a local teleprompter for recording scripts. Start it with ./crabstick <scripts folder>,
// which runs this router with php -S and CRABSTICK_SCRIPTS set. See README.md for the Zed keybindings.

$scripts = realpath((string) getenv('CRABSTICK_SCRIPTS'));
if ($scripts === false || ! is_dir($scripts)) {
    http_response_code(500);
    exit('Set CRABSTICK_SCRIPTS to a folder of scripts, or start Crabstick with ./crabstick <folder>.');
}
$commandsFile = sys_get_temp_dir().'/crabstick.json';
$actions = ['next', 'back', 'first', 'bigger', 'smaller'];

$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);

function json(mixed $data, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json');
    header('Cache-Control: no-store');
    echo json_encode($data);
}

function readCommands(string $file): array
{
    $data = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;

    return is_array($data) ? $data : ['seq' => 0, 'commands' => []];
}

// The script list, grouped by folder, labelled and ordered by the folder's README.md when it has one.
if ($path === '/api/scripts') {
    $labels = [];
    $readme = is_file($scripts.'/README.md') ? file_get_contents($scripts.'/README.md') : '';
    preg_match_all('/^## (?:\d+\. )?(.+)$|\[([^\]]+)\]\(((?:projects\/)?[^\/)]+)\/[^)]+\)/m', $readme, $matches, PREG_SET_ORDER);
    $heading = null;
    foreach ($matches as $match) {
        if (! empty($match[1])) {
            $heading = trim($match[1]);
        } elseif ($heading !== null && ! isset($labels[$match[3]])) {
            $labels[$match[3]] = str_starts_with($match[3], 'projects/') ? $match[2] : $heading;
        }
    }

    $groups = [];
    $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($scripts, FilesystemIterator::SKIP_DOTS));
    foreach ($files as $file) {
        if ($file->getExtension() !== 'md' || $file->getFilename() === 'README.md') {
            continue;
        }
        $relative = substr($file->getPathname(), strlen($scripts) + 1);
        $folder = dirname($relative);
        $head = implode("\n", array_slice(file($file->getPathname()), 0, 12));
        preg_match('/^# (.+)$/m', $head, $title);
        preg_match('/\*\*Length:\*\* (.+)$/m', $head, $length);
        $groups[$folder] ??= [
            'folder' => $folder,
            'label' => $labels[$folder] ?? ucwords(str_replace('-', ' ', preg_replace('/^\d+-/', '', basename($folder === '.' ? $scripts : $folder)))),
            'order' => ($index = array_search($folder, array_keys($labels), true)) === false ? PHP_INT_MAX : $index,
            'scripts' => [],
        ];
        $groups[$folder]['scripts'][] = [
            'path' => $relative,
            'title' => trim($title[1] ?? basename($relative, '.md')),
            'length' => isset($length[1]) ? trim($length[1]) : null,
        ];
    }

    usort($groups, fn ($a, $b) => [$a['order'], $a['folder']] <=> [$b['order'], $b['folder']]);
    foreach ($groups as &$group) {
        usort($group['scripts'], fn ($a, $b) => strcmp($a['path'], $b['path']));
        unset($group['order']);
    }

    return json(array_values($groups));
}

// One script's Markdown, only from inside the scripts folder.
if ($path === '/api/script') {
    $file = realpath($scripts.'/'.($_GET['path'] ?? ''));
    if ($file === false || ! str_starts_with($file, $scripts.DIRECTORY_SEPARATOR) || ! str_ends_with($file, '.md')) {
        return json(['error' => 'Script not found'], 404);
    }
    header('Content-Type: text/markdown; charset=utf-8');
    header('Cache-Control: no-store');
    readfile($file);

    return true;
}

// Remote control: `curl -X POST 127.0.0.1:4545/next` from a Zed task queues a command for the page.
if (in_array(ltrim($path, '/'), $actions, true)) {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        return json(['error' => 'Use POST'], 405);
    }
    $handle = fopen($commandsFile, 'c+');
    flock($handle, LOCK_EX);
    $data = json_decode(stream_get_contents($handle), true) ?: ['seq' => 0, 'commands' => []];
    $data['seq']++;
    $data['commands'] = array_slice([...$data['commands'], ['seq' => $data['seq'], 'action' => ltrim($path, '/')]], -50);
    ftruncate($handle, 0);
    rewind($handle);
    fwrite($handle, json_encode($data));
    flock($handle, LOCK_UN);
    fclose($handle);

    return json(['seq' => $data['seq']]);
}

// The page polls this for commands newer than the last one it applied.
if ($path === '/api/commands') {
    $data = readCommands($commandsFile);
    $after = (int) ($_GET['after'] ?? 0);

    return json([
        'seq' => $data['seq'],
        'commands' => array_values(array_filter($data['commands'], fn ($command) => $command['seq'] > $after)),
    ]);
}

$assets = ['/' => 'index.html', '/crabstick.css' => 'crabstick.css', '/crabstick.js' => 'crabstick.js'];
if (isset($assets[$path])) {
    $types = ['html' => 'text/html', 'css' => 'text/css', 'js' => 'text/javascript'];
    header('Content-Type: '.$types[pathinfo($assets[$path], PATHINFO_EXTENSION)].'; charset=utf-8');
    header('Cache-Control: no-store');
    readfile(__DIR__.'/'.$assets[$path]);

    return true;
}

return json(['error' => 'Not found'], 404);
