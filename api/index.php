<?php
declare(strict_types=1);
/* Same-origin bridge for the frontend and authenticated media reader. */
if (!headers_sent()) {
    $requestMethod = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
    $requestUriPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
    $apiMount = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/api/index.php')), '/');
    if ($apiMount === '') $apiMount = '/api';
    $route = substr($requestUriPath, strlen($apiMount));
    if ($route === false || $route === '') $route = '/';
    if ($route[0] !== '/') $route = '/' . $route;
    $backendPath = preg_match('~^/api(?:/|$)~', $route) ? $route : '/api' . $route;
    $backendUpstream = trim((string)(getenv('IMPACTA_API_UPSTREAM') ?: ''));
    if ($backendUpstream === '') {
        $host = strtolower(trim((string)(parse_url('http://' . ($_SERVER['HTTP_HOST'] ?? 'localhost'), PHP_URL_HOST) ?: 'localhost'), '[]'));
        $privateIpv4 = filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) && (
            preg_match('/^10\./', $host) || preg_match('/^192\.168\./', $host) ||
            preg_match('/^172\.(1[6-9]|2[0-9]|3[01])\./', $host) || preg_match('/^169\.254\./', $host)
        );
        $localHost = in_array($host, ['localhost', '127.0.0.1', '::1'], true) ||
            str_ends_with($host, '.local') || $privateIpv4;
        $backendUpstream = 'http://127.0.0.1:' . ($localHost ? '5001' : '5000');
    }
    $target = rtrim($backendUpstream, '/') . $backendPath;
    if (!empty($_SERVER['QUERY_STRING'])) $target .= '?' . $_SERVER['QUERY_STRING'];

    $incomingHeaders = function_exists('getallheaders') ? getallheaders() : [];
    $allowedHeaders = ['accept', 'content-type', 'authorization', 'cookie', 'origin', 'range', 'if-range', 'x-requested-with', 'x-csrf-token', 'x-device-id'];
    $forwardHeaders = [];
    foreach ($incomingHeaders as $headerName => $headerValue) {
        if (in_array(strtolower($headerName), $allowedHeaders, true)) {
            $forwardHeaders[] = $headerName . ': ' . $headerValue;
        }
    }
    $clientIp = trim((string)($_SERVER['REMOTE_ADDR'] ?? ''));
    if (filter_var($clientIp, FILTER_VALIDATE_IP)) $forwardHeaders[] = 'X-Forwarded-For: ' . $clientIp;
    foreach (['HTTP_RANGE' => 'Range', 'HTTP_IF_RANGE' => 'If-Range'] as $serverKey => $headerName) {
        if (empty($_SERVER[$serverKey])) continue;
        $alreadyForwarded = array_filter($forwardHeaders, static fn($header) => stripos($header, $headerName . ':') === 0);
        if (!$alreadyForwarded) $forwardHeaders[] = $headerName . ': ' . $_SERVER[$serverKey];
    }
    if (!array_filter($forwardHeaders, static fn($header) => stripos($header, 'accept:') === 0)) {
        $forwardHeaders[] = 'Accept: application/json';
    }
    $requestBody = file_get_contents('php://input');
    $upstreamStatus = 502;
    $forwardResponseHeader = static function (string $line) use (&$upstreamStatus, $apiMount): void {
        $trimmed = trim($line);
        if (preg_match('~^HTTP/\S+\s+(\d{3})~i', $trimmed, $match)) {
            $upstreamStatus = (int)$match[1];
            http_response_code($upstreamStatus);
            return;
        }
        if (!str_contains($line, ':')) return;
        [$name, $value] = explode(':', $line, 2);
        $lowerName = strtolower(trim($name));
        if (!in_array($lowerName, [
            'content-type', 'content-length', 'cache-control', 'content-disposition',
            'content-range', 'accept-ranges', 'etag', 'last-modified', 'retry-after',
            'x-content-type-options', 'x-impacta-downloads', 'set-cookie'
        ], true)) return;
        $value = trim($value);
        if ($lowerName === 'set-cookie') {
            $value = preg_replace('~;\s*Path=/api(?=;|$)~i', '; Path=' . $apiMount, $value) ?? $value;
        }
        header(trim($name) . ': ' . $value, false);
    };

    if (function_exists('curl_init')) {
        $curl = curl_init($target);
        curl_setopt_array($curl, [
            CURLOPT_RETURNTRANSFER => false,
            CURLOPT_HEADER => false,
            CURLOPT_CUSTOMREQUEST => $requestMethod,
            CURLOPT_HTTPHEADER => $forwardHeaders,
            CURLOPT_CONNECTTIMEOUT => 6,
            CURLOPT_TIMEOUT => 120,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_HEADERFUNCTION => static function ($handle, string $line) use ($forwardResponseHeader): int {
                $forwardResponseHeader($line);
                return strlen($line);
            },
            CURLOPT_WRITEFUNCTION => static function ($handle, string $chunk): int {
                echo $chunk;
                if (ob_get_level() > 0) @ob_flush();
                flush();
                return strlen($chunk);
            },
        ]);
        if ($requestBody !== '' && !in_array($requestMethod, ['GET', 'HEAD'], true)) {
            curl_setopt($curl, CURLOPT_POSTFIELDS, $requestBody);
        }
        $ok = curl_exec($curl);
        $curlError = curl_error($curl);
        $upstreamStatus = (int)curl_getinfo($curl, CURLINFO_RESPONSE_CODE) ?: $upstreamStatus;
        curl_close($curl);
        if ($ok === false) {
            error_log('[Impacta API bridge] cURL failed: ' . $curlError);
            if (!headers_sent()) {
                http_response_code(502);
                header('Content-Type: application/json; charset=utf-8');
                echo json_encode(['error' => 'A API Impacta nao esta acessivel. Confirma se o backend esta activo.'], JSON_UNESCAPED_UNICODE);
            }
            exit;
        }
        http_response_code($upstreamStatus);
        exit;
    }

    if (filter_var(ini_get('allow_url_fopen'), FILTER_VALIDATE_BOOLEAN)) {
        $streamHeaders = implode("\r\n", $forwardHeaders);
        $context = stream_context_create(['http' => [
            'method' => $requestMethod,
            'header' => $streamHeaders,
            'content' => in_array($requestMethod, ['GET', 'HEAD'], true) ? '' : $requestBody,
            'ignore_errors' => true,
            'timeout' => 120,
        ]]);
        $upstreamBody = @file_get_contents($target, false, $context);
        $upstreamHeaders = $http_response_header ?? [];
        foreach ($upstreamHeaders as $line) $forwardResponseHeader($line);
        if ($upstreamBody !== false) {
            http_response_code($upstreamStatus);
            if ($requestMethod !== 'HEAD' && !in_array($upstreamStatus, [204, 304], true)) {
                header('Content-Length: ' . strlen($upstreamBody));
                echo $upstreamBody;
            }
            exit;
        }
    }

    http_response_code(502);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'A API Impacta nao esta acessivel. Confirma se o backend esta activo.'], JSON_UNESCAPED_UNICODE);
    exit;
}
// Same-origin bridge for Apache/XAMPP clients. The API remains on localhost;
// the phone only needs access to Apache's existing port 80.
$apiPrefix = '/Impactaa/api';
$requestPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$requestPath = is_string($requestPath) ? $requestPath : '/';
if (strncmp($requestPath, $apiPrefix, strlen($apiPrefix)) !== 0) {
    http_response_code(404);
    exit;
}

$route = substr($requestPath, strlen($apiPrefix));
$backendUpstream = trim((string)(getenv('IMPACTA_API_UPSTREAM') ?: ''));
if ($backendUpstream === '') {
    $host = strtolower(trim((string)(parse_url('http://' . ($_SERVER['HTTP_HOST'] ?? 'localhost'), PHP_URL_HOST) ?: 'localhost'), '[]'));
    $privateIpv4 = filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) && (
        preg_match('/^10\./', $host) || preg_match('/^192\.168\./', $host) ||
        preg_match('/^172\.(1[6-9]|2[0-9]|3[01])\./', $host) || preg_match('/^169\.254\./', $host)
    );
    $localHost = in_array($host, ['localhost', '127.0.0.1', '::1'], true) ||
        str_ends_with($host, '.local') || $privateIpv4;
    $backendUpstream = 'http://127.0.0.1:' . ($localHost ? '5001' : '5000');
}
$target = rtrim($backendUpstream, '/') . '/api' . ($route === '' ? '/' : $route);
if (!empty($_SERVER['QUERY_STRING'])) {
    $target .= '?' . $_SERVER['QUERY_STRING'];
}

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$allowedMethods = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
if (!in_array($method, $allowedMethods, true)) {
    http_response_code(405);
    header('Allow: GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS');
    exit;
}

$forwardHeaders = [];
foreach (['HTTP_ACCEPT' => 'Accept', 'CONTENT_TYPE' => 'Content-Type', 'HTTP_AUTHORIZATION' => 'Authorization', 'HTTP_ORIGIN' => 'Origin', 'HTTP_RANGE' => 'Range', 'HTTP_IF_RANGE' => 'If-Range'] as $key => $name) {
    if (!empty($_SERVER[$key])) {
        $forwardHeaders[] = $name . ': ' . $_SERVER[$key];
    }
}
$clientIp = trim((string)($_SERVER['REMOTE_ADDR'] ?? ''));
if (filter_var($clientIp, FILTER_VALIDATE_IP)) {
    $forwardHeaders[] = 'X-Forwarded-For: ' . $clientIp;
}
if (!empty($_SERVER['HTTP_COOKIE'])) {
    $forwardHeaders[] = 'Cookie: ' . $_SERVER['HTTP_COOKIE'];
}

$body = file_get_contents('php://input');
$responseHeaders = [];
$curl = curl_init($target);
if ($curl === false) {
    http_response_code(502);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'Não foi possível ligar à API local.']);
    exit;
}

curl_setopt_array($curl, [
    CURLOPT_CUSTOMREQUEST => $method,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => $forwardHeaders,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_TIMEOUT => 120,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_HEADERFUNCTION => static function ($handle, string $line) use (&$responseHeaders): int {
        $length = strlen($line);
        $parts = explode(':', $line, 2);
        if (count($parts) === 2) {
            $responseHeaders[strtolower(trim($parts[0]))][] = trim($parts[1]);
        }
        return $length;
    },
]);
if (!in_array($method, ['GET', 'HEAD', 'OPTIONS'], true) && $body !== false && $body !== '') {
    curl_setopt($curl, CURLOPT_POSTFIELDS, $body);
}

$responseBody = curl_exec($curl);
$curlError = curl_errno($curl);
$status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
curl_close($curl);
if ($responseBody === false || $curlError !== 0) {
    http_response_code(502);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'A API local não está disponível.']);
    exit;
}

http_response_code($status > 0 ? $status : 502);
foreach (['content-type', 'cache-control', 'content-disposition', 'content-range', 'accept-ranges', 'etag', 'last-modified', 'retry-after'] as $name) {
    foreach ($responseHeaders[$name] ?? [] as $value) {
        header($name . ': ' . $value, false);
    }
}
if ($method !== 'HEAD' && !in_array($status, [204, 304], true)) {
    header('Content-Length: ' . strlen($responseBody));
} elseif ($method === 'HEAD') {
    foreach ($responseHeaders['content-length'] ?? [] as $value) {
        header('Content-Length: ' . $value, false);
    }
}
foreach ($responseHeaders['set-cookie'] ?? [] as $cookie) {
    $cookie = preg_replace('/;\s*Path=\/api(?=;|$)/i', '; Path=/Impactaa/api', $cookie) ?? $cookie;
    header('Set-Cookie: ' . $cookie, false);
}
if ($method !== 'HEAD') {
    echo $responseBody;
}
