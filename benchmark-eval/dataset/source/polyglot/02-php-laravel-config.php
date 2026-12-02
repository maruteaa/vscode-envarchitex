<?php
// PHP Laravel application and cache configuration
/* Legacy: getenv('PHP_LEGACY_KEY') */

return [
    'app_name' => env('APP_NAME', 'EnvArchitex'),
    'debug' => env('APP_DEBUG', false),
    'cache_ttl' => env('CACHE_TTL', 3600),
    'port' => intval(getenv('APP_PORT')),
    'rate_limit' => floatval(getenv('RATE_LIMIT_FACTOR')),
    'strict_ssl' => boolval(env('STRICT_SSL')),
    'api_key' => getenv('EXTERNAL_API_KEY', true),
    'queue_driver' => $_ENV['QUEUE_CONNECTION'],
    'server_region' => $_SERVER['AWS_DEFAULT_REGION'],
    'doc_hint' => "Ensure env('FAKE_PHP_VAR') is set in production",
];
